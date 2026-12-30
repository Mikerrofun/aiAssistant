import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { projectsRepository } from "@/entities/project/api/projects.repository";
import type { ProjectRecord } from "@/entities/project/model/types";
import { projectNotesRepository } from "@/entities/project-note/api/project-notes.repository";
import { remindersRepository } from "@/entities/reminder/api/reminders.repository";
import { tasksRepository } from "@/entities/task/api/tasks.repository";
import { getWorkspaceMeta } from "@/shared/db/workspace-meta";
import { AppError } from "@/shared/lib/errors";
import { serializeReminder } from "./reminders.routes";

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const prioritySchema = z.enum(["P1", "P2", "P3"]);
const lifecycleSchema = z.enum(["PERMANENT", "TEMPORARY", "PLANNED", "SUPPORTING", "EXPLORATORY"]);

const createProjectSchema = z.object({
  parentId: z.string().uuid().nullable().optional(),
  slug: z.string().trim().min(1).max(80).nullable().optional(),
  name: z.string().trim().min(1, "Укажите название проекта").max(200),
  description: z.string().nullable().optional(),
  profile: z.string().nullable().optional(),
  roleSummary: z.string().nullable().optional(),
  rules: z.string().nullable().optional(),
  priority: prioritySchema.optional(),
  lifecycle: lifecycleSchema.optional(),
});

const updateProjectSchema = z.object({
  name: z.string().trim().min(1, "Укажите название проекта").max(200).optional(),
  description: z.string().nullable().optional(),
  profile: z.string().nullable().optional(),
  roleSummary: z.string().nullable().optional(),
  rules: z.string().nullable().optional(),
  priority: prioritySchema.optional(),
  lifecycle: lifecycleSchema.optional(),
});

function assertUuid(id: string, code = "project_not_found", message = "Проект не найден"): void {
  if (!UUID_REGEX.test(id)) {
    throw new AppError(code, 404, message);
  }
}

function serializeProject(project: ProjectRecord, activeTasksCount = 0) {
  return {
    id: project.id,
    parentId: project.parentId,
    slug: project.slug,
    name: project.name,
    description: project.description ?? "",
    profile: project.profile ?? "",
    roleSummary: project.roleSummary ?? "",
    rules: project.rules ?? "",
    priority: project.priority,
    lifecycle: project.lifecycle,
    isActive: project.isActive,
    archived: !project.isActive || project.archivedAt !== null,
    archivedAt: project.archivedAt ? project.archivedAt.toISOString() : null,
    createdAt: project.createdAt.toISOString(),
    updatedAt: project.updatedAt.toISOString(),
    activeTasksCount,
  };
}

export function registerProjectsRoutes(app: FastifyInstance): void {
  app.get("/api/projects", async (request, reply) => {
    const query = request.query as { includeArchived?: string } | undefined;
    const includeArchived = query?.includeArchived !== "false";

    const [allProjects, taskCounts] = await Promise.all([
      projectsRepository.listAll({ includeArchived }),
      tasksRepository.countActiveByProject(),
    ]);

    const subprojectsByParent = new Map<string, ReturnType<typeof serializeProject>[]>();
    for (const project of allProjects) {
      if (!project.parentId) continue;
      const serialized = serializeProject(project, taskCounts.get(project.id) ?? 0);
      const bucket = subprojectsByParent.get(project.parentId);
      if (bucket) {
        bucket.push(serialized);
      } else {
        subprojectsByParent.set(project.parentId, [serialized]);
      }
    }

    const rootProjects = allProjects
      .filter((project) => project.parentId === null)
      .map((root) => {
        const directCount = taskCounts.get(root.id) ?? 0;
        const subprojects = subprojectsByParent.get(root.id) ?? [];
        const activeSubprojectsTasks = subprojects
          .filter((sub) => !sub.archived)
          .reduce((sum, sub) => sum + sub.activeTasksCount, 0);

        return {
          ...serializeProject(root, directCount),
          subprojects,
          subprojectsCount: subprojects.filter((sub) => !sub.archived).length,
          treeActiveTasksCount: directCount + activeSubprojectsTasks,
        };
      });

    return reply.send({ projects: rootProjects });
  });

  app.get("/api/projects/meta", async (_request, reply) => {
    const meta = await getWorkspaceMeta();
    return reply.send(meta);
  });

  app.get("/api/projects/:id", async (request, reply) => {
    const params = request.params as { id: string };
    const query = request.query as { includeArchivedNotes?: string } | undefined;
    assertUuid(params.id);

    const project = await projectsRepository.findById(params.id);
    if (!project) {
      throw new AppError("project_not_found", 404, "Проект не найден");
    }

    const [parent, subprojects, projectTasks, notes, taskCounts] = await Promise.all([
      project.parentId ? projectsRepository.findById(project.parentId) : Promise.resolve(null),
      project.parentId === null
        ? projectsRepository.listSubprojects(project.id, { includeArchived: true })
        : Promise.resolve([]),
      tasksRepository.list({
        projectId: project.id,
        includeSubprojects: false,
        includeArchivedProjects: true,
      }),
      projectNotesRepository.listByProject(project.id, {
        includeArchived: query?.includeArchivedNotes === "true",
      }),
      tasksRepository.countActiveByProject(),
    ]);

    const remindersByTask = await remindersRepository.listPendingByTaskIds(
      projectTasks.map((task) => task.id),
    );

    return reply.send({
      project: serializeProject(project, taskCounts.get(project.id) ?? 0),
      parent: parent ? serializeProject(parent, taskCounts.get(parent.id) ?? 0) : null,
      subprojects: subprojects.map((sub) => serializeProject(sub, taskCounts.get(sub.id) ?? 0)),
      tasks: projectTasks.map((task) => ({
        ...task,
        reminders: (remindersByTask.get(task.id) ?? []).map(serializeReminder),
      })),
      notes,
    });
  });

  app.post("/api/projects", async (request, reply) => {
    const parsed = createProjectSchema.safeParse(request.body);
    if (!parsed.success) {
      throw new AppError(
        "invalid_project",
        400,
        parsed.error.issues[0]?.message ?? "Некорректные данные проекта",
      );
    }

    const created = await projectsRepository.create(parsed.data);
    return reply.status(201).send({ project: serializeProject(created, 0) });
  });

  app.patch("/api/projects/:id", async (request, reply) => {
    const params = request.params as { id: string };
    assertUuid(params.id);

    const parsed = updateProjectSchema.safeParse(request.body);
    if (!parsed.success) {
      throw new AppError(
        "invalid_project",
        400,
        parsed.error.issues[0]?.message ?? "Некорректные данные проекта",
      );
    }

    const updated = await projectsRepository.update(params.id, parsed.data);
    if (!updated) {
      throw new AppError("project_not_found", 404, "Проект не найден");
    }

    const taskCounts = await tasksRepository.countActiveByProject();
    return reply.send({ project: serializeProject(updated, taskCounts.get(updated.id) ?? 0) });
  });

  app.post("/api/projects/:id/archive", async (request, reply) => {
    const params = request.params as { id: string };
    assertUuid(params.id);

    const updated = await projectsRepository.setArchived(params.id, true);
    if (!updated) {
      throw new AppError("project_not_found", 404, "Проект не найден");
    }

    return reply.send({ project: serializeProject(updated, 0) });
  });

  app.post("/api/projects/:id/restore", async (request, reply) => {
    const params = request.params as { id: string };
    assertUuid(params.id);

    const updated = await projectsRepository.setArchived(params.id, false);
    if (!updated) {
      throw new AppError("project_not_found", 404, "Проект не найден");
    }

    const taskCounts = await tasksRepository.countActiveByProject();
    return reply.send({ project: serializeProject(updated, taskCounts.get(updated.id) ?? 0) });
  });
}
