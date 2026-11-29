import {
  addDoc, collection, limit, onSnapshot, orderBy, query, serverTimestamp, Timestamp,
} from "firebase/firestore";
import { PUSH_BODY_LIMIT, PUSH_TITLE_LIMIT } from "./broadcastSchedule";
import { auth, db } from "./firebase";

export type CustomerBroadcast = {
  id: string;
  title: string;
  body: string;
  scheduledFor: Timestamp | null;
  status: "queued" | "sending" | "complete" | "failed";
  accepted?: number;
  rejected?: number;
};

const broadcasts = () => collection(db, "customerBroadcasts");

export function subscribeToCustomerBroadcasts(onChange: (items: CustomerBroadcast[]) => void, onError: () => void) {
  return onSnapshot(query(broadcasts(), orderBy("createdAt", "desc"), limit(20)), (snapshot) => {
    onChange(snapshot.docs.map((entry) => ({ ...entry.data(), id: entry.id }) as CustomerBroadcast));
  }, onError);
}

export async function enqueueCustomerBroadcast(title: string, body: string, scheduledFor: Date | null) {
  const user = auth.currentUser;
  if (!user) throw new Error("Logg inn som administrator.");
  title = title.trim();
  body = body.trim();
  if (!title || title.length > PUSH_TITLE_LIMIT || !body || body.length > PUSH_BODY_LIMIT) {
    throw new Error("Skriv en tittel og en melding innenfor tegngrensene.");
  }
  if (scheduledFor && scheduledFor.getTime() <= Date.now()) {
    throw new Error("Velg et tidspunkt frem i tid.");
  }
  const sendAt = scheduledFor ? Timestamp.fromDate(scheduledFor) : serverTimestamp();
  await addDoc(broadcasts(), {
    title, body, status: "queued", createdBy: user.uid, createdAt: serverTimestamp(),
    scheduledFor: sendAt, nextRunAt: sendAt,
  });
}
