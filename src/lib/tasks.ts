export type TaskStatus = "todo" | "done";
export type Task = {
  id: string;
  title: string;
  status: TaskStatus;
  assigneeId?: string;
  assigneeName?: string;
  dueDate?: string;
  itineraryItemId?: string;
  activity?: { title: string; date: string };
  completionNote?: string;
  completedAt?: string;
  completedBy?: string;
  completedByName?: string;
};

export type TaskFilters = { mine?: boolean; status?: TaskStatus; limit?: number; cursor?: string };

export const taskIdPattern = /^[0-9a-f]{24}$/i;
