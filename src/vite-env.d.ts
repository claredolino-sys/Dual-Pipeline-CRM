/// <reference types="vite/client" />

declare module 'virtual:firebase-config' {
  export interface VirtualFirebaseConfig {
    apiKey?: string;
    authDomain?: string;
    projectId?: string;
    storageBucket?: string;
    messagingSenderId?: string;
    appId?: string;
    firestoreDatabaseId?: string;
  }
  const config: VirtualFirebaseConfig | null;
  export default config;
}
