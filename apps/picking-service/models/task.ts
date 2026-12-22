import { pickingTaskId, shipmentId, type Reservation } from "../../../packages/contracts";

export type Task = { taskId: string; shipmentId: string; snapshot: Reservation };

export function taskFor(snapshot: Reservation): Task {
  return {
    taskId: pickingTaskId(snapshot.orderId),
    shipmentId: shipmentId(snapshot.orderId),
    snapshot,
  };
}

export const taskView = (row: Task) => ({
  ...row.snapshot,
  ...(row.snapshot.parentId ? { orderId: row.snapshot.parentId, partId: row.snapshot.orderId } : {}),
  assignmentVersion: 2,
  taskId: row.taskId,
  shipmentId: row.shipmentId,
  kind: row.snapshot.state === "CANCELLING" ? "RETURN" : "PICK",
});
