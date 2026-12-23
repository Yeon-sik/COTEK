import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import type { Task, TaskDetailsChanges } from "../../../types";
import type { TaskDropPlacement } from "../taskReorder";
import { ChecklistTaskRow } from "./ChecklistTaskRow";

interface ChecklistTaskListProps {
  dragOverPlacement: TaskDropPlacement;
  dragOverTaskId: string | null;
  draggedTaskId: string | null;
  emptyText: string;
  items: Task[];
  onUpdateDetails?: (id: string, changes: TaskDetailsChanges) => void | Promise<void>;
  onSkipOccurrence?: (id: string) => void | Promise<void>;
  onDirtyChange?: (id: string, dirty: boolean) => void;
  today: string;
  onDelete: (taskId: string) => void;
  onReorder?: (sourceId: string, targetId: string, placement: TaskDropPlacement) => void;
  onPointerDown: (
    event: ReactPointerEvent<HTMLButtonElement>,
    taskId: string,
  ) => void;
  onToggle: (taskId: string) => void;
  onUpdatePlannedDate: (taskId: string, plannedDate: string | null) => void;
  onUpdateSchedule: (
    taskId: string,
    dueDate: string | null,
    dueTime: string | null,
  ) => void;
  onUpdateText: (taskId: string, text: string) => void;
}

export function ChecklistTaskList({
  dragOverPlacement,
  dragOverTaskId,
  draggedTaskId,
  emptyText,
  items,
  onUpdateDetails,
  onSkipOccurrence,
  onDirtyChange,
  today,
  onDelete,
  onReorder,
  onPointerDown,
  onToggle,
  onUpdatePlannedDate,
  onUpdateSchedule,
  onUpdateText,
}: ChecklistTaskListProps) {
  const [moveAnnouncement, setMoveAnnouncement] = useState("");
  const pendingMove = useRef<{ id: string; index: number; trigger: HTMLButtonElement } | null>(null);

  useEffect(() => {
    const move = pendingMove.current;
    if (!move) return;
    pendingMove.current = null;
    const task = items[move.index];
    if (task?.id !== move.id || !move.trigger.isConnected) return;

    // At a boundary the clicked arrow becomes disabled. Keep focus on the same row.
    const target = move.trigger.disabled
      ? move.trigger.closest("[data-task-row-id]")?.querySelector<HTMLButtonElement>("[data-reorder-handle]")
      : move.trigger;
    target?.focus();
    setMoveAnnouncement(`${task.text || "할 일"} · ${items.length}개 중 ${move.index + 1}번째로 이동했습니다.`);
  }, [items]);

  function moveTask(index: number, direction: -1 | 1, trigger: HTMLButtonElement) {
    const targetIndex = index + direction;
    const target = items[targetIndex];
    if (!target || !onReorder) return;
    const source = items[index];
    pendingMove.current = { id: source.id, index: targetIndex, trigger };
    onReorder(source.id, target.id, direction === -1 ? "before" : "after");
  }

  if (items.length === 0) {
    return (
      <div className="rounded-md border border-dashed border-slate-300 bg-slate-50 px-4 py-6 text-center text-sm text-slate-500 dark:border-neutral-800 dark:bg-neutral-950 dark:text-neutral-400">
        {emptyText}
      </div>
    );
  }

  return (
    <div className="space-y-1.5">
      <p className="sr-only" role="status" aria-live="polite" aria-atomic="true">{moveAnnouncement}</p>
      {items.map((task, index) => (
        <ChecklistTaskRow
          key={task.id}
          dragOverPlacement={dragOverPlacement}
          isDragging={draggedTaskId === task.id}
          isDropTarget={
            dragOverTaskId === task.id && draggedTaskId !== task.id
          }
          task={task}
          today={today}
          onUpdateDetails={onUpdateDetails}
          onSkipOccurrence={onSkipOccurrence}
          onDirtyChange={onDirtyChange}
          onDelete={onDelete}
          onPointerDown={onPointerDown}
          canMoveUp={index > 0}
          canMoveDown={index < items.length - 1}
          onMove={onReorder ? (direction, trigger) => moveTask(index, direction, trigger) : undefined}
          onToggle={onToggle}
          onUpdatePlannedDate={onUpdatePlannedDate}
          onUpdateSchedule={onUpdateSchedule}
          onUpdateText={onUpdateText}
        />
      ))}
    </div>
  );
}
