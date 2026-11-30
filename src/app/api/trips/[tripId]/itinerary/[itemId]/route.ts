import { changeItinerary } from "@/server/itinerary-api";

type Context = { params: Promise<{ tripId: string; itemId: string }> };

async function change(request: Request, { params }: Context) {
  const { tripId, itemId } = await params;
  return changeItinerary(request, tripId, itemId);
}

export { change as PATCH, change as DELETE };
