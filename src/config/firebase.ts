import "dotenv/config";
import {
  applicationDefault,
  getApps,
  initializeApp,
  type App,
} from "firebase-admin/app";
import {
  getFirestore,
  type Firestore,
} from "firebase-admin/firestore";

const projectId = process.env.FIREBASE_PROJECT_ID?.trim();

if (!projectId) {
  throw new Error("FIREBASE_PROJECT_ID must be set to initialize Firebase Admin.");
}

const existingApp: App | undefined = getApps().find(
  (firebaseApp) => firebaseApp.name === "[DEFAULT]",
);

if (
  existingApp?.options.projectId &&
  existingApp.options.projectId !== projectId
) {
  throw new Error(
    "Firebase Admin is already initialized with a different project ID.",
  );
}

const firebaseApp =
  existingApp ??
  initializeApp({
    credential: applicationDefault(),
    projectId,
  });

export const firestore: Firestore = getFirestore(firebaseApp);
