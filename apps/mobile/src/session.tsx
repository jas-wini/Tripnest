import { onAuthStateChanged, type User } from "firebase/auth";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { mobileAuth } from "./auth";

const Session = createContext<{ user: User | null; loading: boolean; error: string }>({ user: null, loading: true, error: "" });

export function SessionProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState({ user: null as User | null, loading: true, error: "" });
  useEffect(() => {
    try {
      return onAuthStateChanged(mobileAuth(), user => setSession({ user, loading: false, error: "" }));
    } catch (error) {
      setSession({ user: null, loading: false, error: error instanceof Error ? error.message : "Sign-in is unavailable." });
    }
  }, []);
  return <Session.Provider value={session}>{children}</Session.Provider>;
}

export function useSession() {
  return useContext(Session);
}
