import "firebase/auth";
import type { Persistence } from "firebase/auth";

declare module "firebase/auth" {
  // Firebase's React Native runtime exports this, but the public type entry uses browser types.
  export function getReactNativePersistence(storage: {
    getItem(key: string): Promise<string | null>;
    setItem(key: string, value: string): Promise<void>;
    removeItem(key: string): Promise<void>;
  }): Persistence;
}
