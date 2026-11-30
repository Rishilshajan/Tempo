/**
 * TEMPO-003 - ConnectedDay: composes reused presentation and a single state hook.
 * Code map: src/components/code-map.md.
 */
"use client";
import { DaySubtasks } from "./day-subtasks";
import { DayCommandCenter } from "./day-command-center";
import { DayNavigation } from "./day-navigation";
import { useDayData } from "./use-day-data";
/**
 * TEMPO-003-F06 - ConnectedDay
 * Purpose: Composes the live day using useDayData, with a loading fallback.
 * Used by: See src/components/code-map.md for direct callers.
 * Trigger: The owning view renders or its associated interaction runs.
 */
export function ConnectedDay(input: Parameters<typeof useDayData>[0]) {
  const model = useDayData(input);
  const { props, user, clock, setSelected, today, date, backlog, scheduledSteps, dueSteps, steps, dated, fixed, completed, focus, planTask, rescheduleTask, focusSaving, ready, day, chooseFocus } = model;
  return (
    <div className="min-w-0">
      {!ready || !day || !clock ? (
        <>
          <div className="mb-5 flex justify-end">
            <DayNavigation
              date={date}
              today={today}
              onDateChange={(value) =>
                setSelected(value === today ? null : value)
              }
              onCreateTask={props.onCreateTask}
            />
          </div>
          <div
            role="status"
            aria-live="polite"
            className="rounded-xl border border-border bg-card px-5 py-14 text-center text-sm text-muted-foreground"
          >
            Loading the complete day…
          </div>
        </>
      ) : (
        <DayCommandCenter
          navigation={
            <DayNavigation
              date={date}
              today={today}
              onDateChange={setSelected}
              onCreateTask={props.onCreateTask}
            />
          }
          key={date}
          focusSteps={steps}
          subtasks={<DaySubtasks key={date} steps={steps} onOpen={props.onOpenTask} onFocus={chooseFocus} focusSaving={focusSaving || date < today} focus={focus ?? null}
            hasMore={scheduledSteps.status === "CanLoadMore" || dueSteps.status === "CanLoadMore"}
            loading={[scheduledSteps, dueSteps].some(feed => feed.status === "LoadingFirstPage" || feed.status === "LoadingMore")}
            onLoadMore={() => { if (scheduledSteps.status === "CanLoadMore") scheduledSteps.loadMore(50); if (dueSteps.status === "CanLoadMore") dueSteps.loadMore(50); }} />}
          {...props}
          tasks={[
            ...backlog.results,
            ...dated.results,
            ...fixed.results,
            ...completed.results,
          ]}
          day={day}
          now={clock.now}
          name={user?.firstName ?? undefined}
          focus={focus ?? null}
          loadingMore={
            (date === today && backlog.status !== "Exhausted") ||
            [dated, fixed, completed].some(
              (feed) => feed.status !== "Exhausted",
            )
          }
          focusSaving={focusSaving}
          onRescheduleTask={(task, schedule) =>
            rescheduleTask({ id: task._id, schedule })
          }
          onPlanTask={(task) =>
            planTask({
              id: task._id,
              from: "carried",
              to: "planned",
              continueToday: true,
            })
          }
          onFocus={chooseFocus}
        />
      )}
    </div>
  );
}
