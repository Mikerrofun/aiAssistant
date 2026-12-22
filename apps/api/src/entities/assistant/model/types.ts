export type Assistant = {
  id: string;
  key: string;
  name: string;
  promptVersion: string;
  tools: { name: string; description: string }[];
  createdAt: Date;
  updatedAt: Date;
};
