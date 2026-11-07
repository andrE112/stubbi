import { createContext, useContext, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import type { PublicUser } from '@stubbi/shared';

type AuthContextValue = {
  user: PublicUser | null;
  setUser: (user: PublicUser) => void;
  clearUser: () => void;
};

// A React context shares one value with every component below it in the tree,
// without passing it down as a prop through each layout and page. This one holds
// the logged-in user, read anywhere below AppLayout with useAuth() below.
const AuthContext = createContext<AuthContextValue | null>(null);

type AuthProviderProps = {
  /** The user from the router's root loader (null if nobody is logged in). */
  initialUser: PublicUser | null;
  children: ReactNode;
};

/**
 * Wraps the app (mounted once, in AppLayout) and holds the current user in React
 * state, seeded from the root loader. The loaders stay in charge of fetching: this
 * is only a place to read and update the result without prop-drilling it through
 * every page.
 */
export function AuthProvider({ initialUser, children }: AuthProviderProps) {
  const [user, setUserState] = useState<PublicUser | null>(initialUser);

  // Tracks the last `initialUser` we've seen, so a new one (a fresh object from the
  // router, not just an equal one) can be noticed below.
  const [prevInitialUser, setPrevInitialUser] = useState(initialUser);

  // React Router re-runs the root loader after a login or change-password action
  // succeeds (every loader revalidates once an action completes), which produces a
  // new `initialUser` here. Adjusting state while rendering (rather than in a
  // useEffect) applies it in the same render pass instead of one render late; see
  // "Adjusting some state when a prop changes" in the React docs.
  if (initialUser !== prevInitialUser) {
    setPrevInitialUser(initialUser);
    setUserState(initialUser);
  }

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      setUser: setUserState,
      clearUser: () => setUserState(null),
    }),
    [user],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

/**
 * The logged-in user, or null, also outside an AuthProvider. For small components used
 * on many pages (UserName), which only adjust how they look and must not fail when a
 * test shows them on their own.
 */
export function useCurrentUser(): PublicUser | null {
  return useContext(AuthContext)?.user ?? null;
}

/** Reads the current user and the helpers to change it. Must be used below an
 * AuthProvider (AppLayout mounts one around every page). */
export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider.');
  }
  return context;
}
