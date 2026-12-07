export interface ClassSessionStudent { id: string; admission_no: string; first_name: string; last_name: string; active: boolean; pending_activation: boolean; historical: boolean }

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Rpc = { rpc: (...args: any[]) => any };

/**
 * Pupils of a class for one session. After the school has promoted into a later session,
 * an older session lists the pupils who had records in that class then, not today's members.
 */
export async function fetchClassSessionStudents(db: Rpc, classId: string, session: string): Promise<ClassSessionStudent[]> {
  const { data, error } = await db.rpc("class_session_students", { _class_id: classId, _session: session });
  if (error) throw new Error(error.message);
  return (data as ClassSessionStudent[] | null) ?? [];
}

/** Today's members must be active and approved; pupils of a closed session are always shown. */
export const isListedPupil = (s: ClassSessionStudent) => s.historical || (s.active && !s.pending_activation);
