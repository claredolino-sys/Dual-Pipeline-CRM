import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  getRedirectResult,
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  signOut,
} from 'firebase/auth';
import { LocalDemoRepository } from '../data/demoRepository';
import { ensureUserProfile, FirestoreRepository } from '../data/firestoreRepository';
import { CrmRepository } from '../data/repository';
import { DEMO_TEAM } from '../data/seed';
import {
  auth,
  googleProvider,
  isFirebaseConfigured,
  testFirestoreConnection,
  toSafeErrorMessage,
} from '../firebase/config';
import {
  AppUser,
  BusinessRuleError,
  CrmSnapshot,
  TeamMember,
  UserRole,
} from '../types/crm';

export interface ToastMessage {
  id: string;
  kind: 'success' | 'error' | 'info';
  title: string;
  description?: string;
}

interface CrmContextValue {
  repo: CrmRepository;
  mode: 'demo' | 'firebase';
  user: AppUser;
  role: UserRole;
  authReady: boolean;
  setDemoRole: (role: UserRole) => void;
  signInWithGoogle: () => Promise<void>;
  signOutToDemo: () => Promise<void>;
  seedLiveData: () => Promise<void>;
  teamMembers: TeamMember[];
  data: CrmSnapshot | null;
  loading: boolean;
  error: string | null;
  reload: () => Promise<void>;
  notify: (toast: Omit<ToastMessage, 'id'>) => void;
  runAction: <T>(fn: () => Promise<T>, successTitle?: string) => Promise<T | null>;
  toasts: ToastMessage[];
  dismissToast: (id: string) => void;
  resolveMemberName: (userId: string) => string;
  resolveContactName: (contactId: string) => string;
  resolveUnitCode: (unitId: string) => string;
}

const CrmContext = createContext<CrmContextValue | null>(null);

const DEMO_ROLE_KEY = 'laya_estates_demo_role_v1';

const ROLE_TO_DEMO_USER: Record<UserRole, AppUser> = {
  admin: {
    uid: 'usr-admin-1',
    displayName: 'Marga Villanueva',
    email: 'marga.v@layaestates.example.ph',
    role: 'admin',
  },
  agent: {
    uid: 'usr-agent-1',
    displayName: 'Paolo Reyes',
    email: 'paolo.r@layaestates.example.ph',
    role: 'agent',
  },
  service_coordinator: {
    uid: 'usr-coord-1',
    displayName: 'Jerome Dizon',
    email: 'jerome.d@layaestates.example.ph',
    role: 'service_coordinator',
  },
};

const demoRepoInstance = new LocalDemoRepository();

export function CrmProvider({ children }: { children: React.ReactNode }) {
  const [demoRole, setDemoRoleState] = useState<UserRole>(() => {
    try {
      const saved = window.localStorage.getItem(DEMO_ROLE_KEY) as UserRole | null;
      if (saved === 'admin' || saved === 'agent' || saved === 'service_coordinator') {
        return saved;
      }
    } catch {
      // ignore
    }
    return 'admin';
  });

  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<AppUser | null>(null);
  const [firestoreRepo, setFirestoreRepo] = useState<FirestoreRepository | null>(null);

  const [data, setData] = useState<CrmSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const notify = useCallback((toast: Omit<ToastMessage, 'id'>) => {
    const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-3), { ...toast, id }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  // Boot connection test + auth listener
  useEffect(() => {
    if (!isFirebaseConfigured || !auth) {
      setAuthReady(true);
      return;
    }
    void testFirestoreConnection();

    const isTopLevelWindow = (() => {
      try {
        return window.self === window.top;
      } catch {
        return false;
      }
    })();

    if (isTopLevelWindow) {
      void getRedirectResult(auth)
        .then(async (cred) => {
          if (!cred?.user) return;
          try {
            const profile = await ensureUserProfile({
              uid: cred.user.uid,
              displayName: cred.user.displayName,
              email: cred.user.email,
              photoURL: cred.user.photoURL,
              emailVerified: cred.user.emailVerified,
            });
            const auditRepo = new FirestoreRepository(profile);
            await auditRepo.recordAudit({
              actor: profile,
              action: 'auth',
              entityType: 'user',
              entityId: profile.uid,
              entityLabel: profile.displayName,
              summary: `${profile.displayName} signed in with Google.`,
              details: profile.email,
            });
          } catch {
            // Do not fail sign-in if audit logging encounters a transient error
          }
          notify({
            kind: 'success',
            title: 'Signed in with Google',
            description: 'Workspace switched to live Cloud Firestore storage.',
          });
        })
        .catch((err) => {
          notify({
            kind: 'error',
            title: 'Google sign-in failed',
            description: toSafeErrorMessage(err, 'Unable to complete Google sign-in.'),
          });
        });
    }

    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      try {
        if (fbUser) {
          const profile = await ensureUserProfile({
            uid: fbUser.uid,
            displayName: fbUser.displayName,
            email: fbUser.email,
            photoURL: fbUser.photoURL,
            emailVerified: fbUser.emailVerified,
          });
          const liveRepo = new FirestoreRepository(profile);
          setFirebaseUser(profile);
          setFirestoreRepo(liveRepo);
        } else {
          setFirebaseUser(null);
          setFirestoreRepo(null);
        }
      } catch (err) {
        notify({
          kind: 'error',
          title: 'Account setup issue',
          description: toSafeErrorMessage(err, 'Unable to load Firebase user profile.'),
        });
        setFirebaseUser(null);
        setFirestoreRepo(null);
      } finally {
        setAuthReady(true);
      }
    });
    return unsub;
  }, [notify]);

  const mode: 'demo' | 'firebase' = firebaseUser && firestoreRepo ? 'firebase' : 'demo';
  const repo: CrmRepository = firestoreRepo ?? demoRepoInstance;
  const user: AppUser = firebaseUser ?? ROLE_TO_DEMO_USER[demoRole];
  const role: UserRole = user.role;

  useEffect(() => {
    repo.setActor?.(user);
  }, [repo, user]);

  const setDemoRole = useCallback(
    (nextRole: UserRole) => {
      if (nextRole === demoRole) return;
      const previousUser = ROLE_TO_DEMO_USER[demoRole];
      const nextUser = ROLE_TO_DEMO_USER[nextRole];
      setDemoRoleState(nextRole);
      try {
        window.localStorage.setItem(DEMO_ROLE_KEY, nextRole);
      } catch {
        // ignore
      }
      void demoRepoInstance.recordAudit?.({
        actor: previousUser,
        action: 'role_switch',
        entityType: 'user',
        entityId: nextUser.uid,
        entityLabel: `${nextUser.displayName} (${nextRole === 'service_coordinator' ? 'Service Coordinator' : nextRole === 'agent' ? 'Agent' : 'Admin'})`,
        summary: `Switched demo role from ${
          demoRole === 'service_coordinator'
            ? 'Service Coordinator'
            : demoRole === 'agent'
            ? 'Agent'
            : 'Admin'
        } to ${
          nextRole === 'service_coordinator'
            ? 'Service Coordinator'
            : nextRole === 'agent'
            ? 'Agent'
            : 'Admin'
        }.`,
        details: `Active demo profile: ${nextUser.displayName}`,
      });
      notify({
        kind: 'info',
        title: `Switched view to ${nextUser.displayName}`,
        description: `Role permissions updated to ${
          nextRole === 'service_coordinator'
            ? 'Service Coordinator'
            : nextRole === 'agent'
            ? 'Agent'
            : 'Admin'
        }.`,
      });
    },
    [demoRole, notify]
  );

  const signInWithGoogle = useCallback(async () => {
    if (!isFirebaseConfigured || !auth || !googleProvider) {
      notify({
        kind: 'info',
        title: 'Cloud sign-in not configured',
        description:
          'Set your VITE_FIREBASE_* environment variables in Netlify and redeploy to enable Google sign-in.',
      });
      return;
    }
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      try {
        const profile = await ensureUserProfile({
          uid: cred.user.uid,
          displayName: cred.user.displayName,
          email: cred.user.email,
          photoURL: cred.user.photoURL,
          emailVerified: cred.user.emailVerified,
        });
        const auditRepo = new FirestoreRepository(profile);
        await auditRepo.recordAudit({
          actor: profile,
          action: 'auth',
          entityType: 'user',
          entityId: profile.uid,
          entityLabel: profile.displayName,
          summary: `${profile.displayName} signed in with Google.`,
          details: profile.email,
        });
      } catch {
        // Do not fail sign-in if audit logging encounters a transient error
      }
      notify({
        kind: 'success',
        title: 'Signed in with Google',
        description: 'Workspace switched to live Cloud Firestore storage.',
      });
    } catch (err) {
      const errCode =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code)
          : '';
      const isTopLevelWindow = (() => {
        try {
          return window.self === window.top;
        } catch {
          return false;
        }
      })();
      if (
        isTopLevelWindow &&
        (errCode === 'auth/popup-blocked' || errCode === 'auth/operation-not-supported-in-this-environment')
      ) {
        try {
          await signInWithRedirect(auth, googleProvider);
          return;
        } catch (redirectErr) {
          notify({
            kind: 'error',
            title: 'Google sign-in failed',
            description: toSafeErrorMessage(redirectErr, 'Unable to redirect to Google sign-in.'),
          });
          return;
        }
      }
      notify({
        kind: 'error',
        title: 'Google sign-in failed',
        description: toSafeErrorMessage(err, 'Unable to sign in with Google.'),
      });
    }
  }, [notify]);

  const signOutToDemo = useCallback(async () => {
    if (!auth) return;
    const previousUser = user;
    try {
      await signOut(auth);
      void demoRepoInstance.recordAudit?.({
        actor: previousUser,
        action: 'auth',
        entityType: 'user',
        entityId: previousUser.uid,
        entityLabel: previousUser.displayName,
        summary: `${previousUser.displayName} signed out to Demo Mode.`,
        details: previousUser.email,
      });
      notify({
        kind: 'info',
        title: 'Signed out',
        description: 'Returned to local Demo Mode.',
      });
    } catch (err) {
      notify({
        kind: 'error',
        title: 'Sign-out failed',
        description: toSafeErrorMessage(err, 'Please try again.'),
      });
    }
  }, [notify, user]);

  const reload = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const snapshot = await repo.loadAll();
      setData(snapshot);
    } catch (err) {
      setError(toSafeErrorMessage(err, 'Unable to load workspace data.'));
    } finally {
      setLoading(false);
    }
  }, [repo]);

  useEffect(() => {
    if (!authReady) return;
    let active = true;
    setLoading(true);
    setError(null);
    const unsubscribe = repo.subscribe((snap) => {
      if (active) setData(snap);
    });
    repo
      .loadAll()
      .then((snap) => {
        if (active) {
          setData(snap);
          setError(null);
        }
      })
      .catch((err) => {
        if (active) {
          setError(toSafeErrorMessage(err, 'Unable to load workspace data.'));
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
      unsubscribe();
    };
  }, [repo, authReady]);

  const seedLiveData = useCallback(async () => {
    if (!firestoreRepo || !firebaseUser) return;
    setLoading(true);
    try {
      await firestoreRepo.seedLiveWorkspace(firebaseUser.uid);
      notify({
        kind: 'success',
        title: 'Sample Metro Manila dataset seeded',
        description: '25 contacts, 15 units, 20 deals, 8 leases, and 12 job orders saved to Firestore.',
      });
    } catch (err) {
      notify({
        kind: 'error',
        title: 'Could not seed Firestore',
        description: toSafeErrorMessage(err, 'Check your role permissions.'),
      });
    } finally {
      setLoading(false);
    }
  }, [firestoreRepo, firebaseUser, notify]);

  const runAction = useCallback(
    async <T,>(fn: () => Promise<T>, successTitle?: string): Promise<T | null> => {
      try {
        const result = await fn();
        if (successTitle) {
          notify({ kind: 'success', title: successTitle });
        }
        return result;
      } catch (err) {
        if (err instanceof BusinessRuleError) {
          notify({ kind: 'error', title: 'Action blocked by policy', description: err.message });
        } else {
          notify({
            kind: 'error',
            title: 'Could not save changes',
            description: toSafeErrorMessage(err, 'Please try again.'),
          });
        }
        return null;
      }
    },
    [notify]
  );

  const resolveMemberName = useCallback(
    (userId: string) => {
      const found =
        repo.teamMembers.find((m) => m.id === userId) ?? DEMO_TEAM.find((m) => m.id === userId);
      return found ? found.name : userId;
    },
    [repo.teamMembers]
  );

  const resolveContactName = useCallback(
    (contactId: string) => data?.contacts.find((c) => c.id === contactId)?.name ?? 'Unknown contact',
    [data]
  );

  const resolveUnitCode = useCallback(
    (unitId: string) => data?.units.find((u) => u.id === unitId)?.code ?? 'Unknown unit',
    [data]
  );

  const value = useMemo<CrmContextValue>(
    () => ({
      repo,
      mode,
      user,
      role,
      authReady,
      setDemoRole,
      signInWithGoogle,
      signOutToDemo,
      seedLiveData,
      teamMembers: repo.teamMembers,
      data,
      loading,
      error,
      reload,
      notify,
      runAction,
      toasts,
      dismissToast,
      resolveMemberName,
      resolveContactName,
      resolveUnitCode,
    }),
    [
      repo,
      mode,
      user,
      role,
      authReady,
      setDemoRole,
      signInWithGoogle,
      signOutToDemo,
      seedLiveData,
      data,
      loading,
      error,
      reload,
      notify,
      runAction,
      toasts,
      dismissToast,
      resolveMemberName,
      resolveContactName,
      resolveUnitCode,
    ]
  );

  return <CrmContext.Provider value={value}>{children}</CrmContext.Provider>;
}

export function useCrm(): CrmContextValue {
  const ctx = useContext(CrmContext);
  if (!ctx) {
    throw new Error('useCrm must be used inside CrmProvider');
  }
  return ctx;
}
