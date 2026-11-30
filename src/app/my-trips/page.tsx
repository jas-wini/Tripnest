import { redirect } from "next/navigation";
import { SignOutButton } from "@/components/auth-button";
import { getSessionUser } from "@/server/auth";

export const dynamic = "force-dynamic";

export default async function MyTrips() {
  const user = await getSessionUser();
  if (!user) redirect("/sign-in");

  return (
    <main>
      <p className="brand">Tripnest</p>
      <h1>My Trips</h1>
      <p>Signed in as {user.email ?? user.name ?? "a Tripnest traveler"}.</p>
      <SignOutButton />
    </main>
  );
}
