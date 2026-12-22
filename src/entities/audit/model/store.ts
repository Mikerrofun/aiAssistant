import { create } from "zustand";
import { makeId } from "@/shared/lib/id";
import type { AuditCategory, AuditEvent, AuditOutcome } from "./types";

interface AuditState {
  events: AuditEvent[];
  log: (input: { category: AuditCategory; title: string; detail?: string; outcome?: AuditOutcome }) => void;
}

export const useAuditStore = create<AuditState>((set) => ({
  events: [],
  log: ({ category, title, detail, outcome = "DONE" }) => {
    const event: AuditEvent = {
      id: makeId("audit"),
      category,
      title,
      detail,
      outcome,
      createdAt: new Date().toISOString(),
    };
    set((state) => ({ events: [event, ...state.events] }));
  },
}));
