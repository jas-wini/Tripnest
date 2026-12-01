export type Idea = {
  id: string;
  authorId: string;
  authorName?: string;
  title: string;
  location?: string;
  notes?: string;
  estimatedCostMinor?: string;
  bookingUrl?: string;
  voteCount: number;
  votedByMe: boolean;
  createdAt: string;
  scheduled?: { id: string; date: string };
};
