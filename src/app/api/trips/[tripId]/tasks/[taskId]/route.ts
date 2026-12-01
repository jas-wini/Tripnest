import { taskMutation } from "@/server/tasks-api";

export async function PATCH(request: Request, { params }: { params: Promise<{ tripId: string; taskId: string }> }) {
  const { tripId, taskId } = await params;
  return taskMutation(request, tripId, "edit", taskId);
}
