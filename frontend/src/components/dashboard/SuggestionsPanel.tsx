"use client";

import { useState, type ReactNode } from "react";
import { format } from "date-fns";
import { CalendarClock, ChevronDown, Layers, Lightbulb, ListFilter, Loader2, PlayCircle, X } from "lucide-react";
import type { Chamber, PendingTestItem, TestSuggestions } from "@/types/domain";
import { suggestionCount, type ChamberSuggestions, type SuggestedItem } from "@/lib/suggestions";
import { Drawer } from "@/components/ui/Drawer";
import { formatDateTime, formatDuration, formatWhen } from "@/lib/format";

const DAY = 86_400_000;

interface Props {
  /** The chamber shown; null when the panel is closed. */
  chamberId: string | null;
  /** Chambers on the timeline, in its order. */
  chambers: Chamber[];
  /** Any chamber's display name, including chambers filtered off the timeline. */
  nameOf: (chamberId: string) => string;
  byChamber: Record<string, ChamberSuggestions>;
  /** The items after the dashboard's Product category and Test type filters. */
  items: PendingTestItem[];
  data?: TestSuggestions;
  loading: boolean;
  /** "16 – 22 Nov 2026" */
  periodLabel: string;
  /** The filters narrowing the items, in words; null when none. */
  filterLabel: string | null;
  now: number;
  onSelect: (chamberId: string) => void;
  onClose: () => void;
}

type State = "join" | "idle" | "busy" | "none";

const stateOf = (c: ChamberSuggestions | undefined): State =>
  !c ? "none" : c.join.length ? "join" : c.start.length ? "idle" : c.busyUntil != null ? "busy" : "none";

const STATE_DOT: Record<State, string> = { join: "bg-[#7c3aed]", idle: "bg-[#12a37a]", busy: "bg-[#90a1b9]", none: "bg-line-strong" };

/**
 * Pending test items LG suggests for each chamber: the ones that can run alongside an identical
 * test already running there (clubbing), and the ones that can start because it is free.
 */
export function SuggestionsPanel({ chamberId, chambers, nameOf, byChamber, items, data, loading, periodLabel, filterLabel, now, onSelect, onClose }: Props) {
  const c = chamberId ? byChamber[chamberId] : undefined;
  const joinable = items.filter((i) => i.suggestions.some((s) => s.fit === "clubbing")).length;
  const free = chambers.filter((ch) => stateOf(byChamber[ch.id]) === "idle").length;
  // A figure picked narrows the chamber tiles to what it counts, one at a time, like the KPI cards.
  const [focus, setFocus] = useState<Focus | null>(null);
  const fits = (id: string, f: Focus | null) =>
    f === "pending" ? suggestionCount(byChamber[id]) > 0 : f === "club" ? stateOf(byChamber[id]) === "join" : f === "free" ? stateOf(byChamber[id]) === "idle" : true;
  const shown = chambers.filter((ch) => fits(ch.id, focus));
  const pick = (f: Focus) => {
    const next = focus === f ? null : f;
    setFocus(next);
    // Keep the selected chamber when it still shows; else go to the first one that does.
    if (chamberId && !fits(chamberId, next)) {
      const first = chambers.find((ch) => fits(ch.id, next));
      if (first) onSelect(first.id);
    }
  };
  const close = () => {
    setFocus(null);
    onClose();
  };

  return (
    <Drawer
      open={chamberId != null}
      onClose={close}
      label="Suggested tests"
      width="max-w-[560px]"
      title={
        <span className="flex items-center gap-2.5">
          <span aria-hidden className="flex size-8 items-center justify-center rounded-lg bg-gradient-to-br from-[#fef3c6] to-[#fde68a] text-[#b45309] shadow-[0_0_0_1px_#fde68a_inset]">
            <Lightbulb size={17} strokeWidth={2.2} />
          </span>
          Suggested tests
        </span>
      }
      subtitle={
        <span className="flex flex-wrap items-center gap-x-1.5">
          Not started items of approved plans created {periodLabel}
          {filterLabel && <span className="text-ink-2">· {filterLabel}</span>}
          {loading && data && (
            <span className="inline-flex items-center gap-1 text-ink-3">
              · <Loader2 size={11} className="animate-spin" aria-hidden /> Updating
            </span>
          )}
        </span>
      }
      footer={
        data && (
          <p className="text-[11px] leading-relaxed text-ink-3">
            LG&apos;s suggestions from its test plans, worked out {formatDateTime(data.asOf, now)}.
            {data.note && <span className="block text-[#973c00]">{data.note}</span>}
          </p>
        )
      }
    >
      {!data ? (
        <PanelSkeleton />
      ) : items.length === 0 ? (
        <Empty filtered={filterLabel != null} note={data.note} />
      ) : (
        <div className="space-y-5">
          <div className="grid grid-cols-3 gap-2">
            <Stat label="Pending items" value={items.length} on={focus === "pending"} hint="Show only the chambers with suggestions" onClick={() => pick("pending")} />
            <Stat label="Clubbing possible" value={joinable} tone="text-[#6d28d9]" on={focus === "club"} hint="Show only the chambers where an item can run alongside the running test" onClick={() => pick("club")} />
            <Stat label="Chambers free now" value={free} tone="text-[#007a55]" on={focus === "free"} hint="Show only the chambers free now" onClick={() => pick("free")} />
          </div>

          <div role="group" aria-label="Chambers" className="grid grid-cols-3 gap-1.5 sm:grid-cols-4">
            {shown.map((ch) => {
              const cs = byChamber[ch.id];
              const state = stateOf(cs);
              const n = suggestionCount(cs);
              const selected = ch.id === chamberId;
              return (
                <button
                  key={ch.id}
                  type="button"
                  aria-pressed={selected}
                  data-testid={`suggest-tile-${ch.id}`}
                  onClick={() => onSelect(ch.id)}
                  className={`flex min-w-0 flex-col gap-1 rounded-lg border px-2.5 py-2 text-left outline-none transition focus-visible:ring-2 focus-visible:ring-brand-500/40 ${
                    selected ? "border-brand-500 bg-brand-50 ring-1 ring-brand-500" : "border-line bg-surface hover:border-line-strong hover:bg-surface-2"
                  }`}
                >
                  <span className="truncate text-[12px] font-semibold text-ink">{ch.name}</span>
                  <span className="flex w-full items-center justify-between gap-1">
                    <span className="flex min-w-0 items-center gap-1 text-[10.5px] text-ink-3">
                      <span aria-hidden className={`size-1.5 shrink-0 rounded-full ${STATE_DOT[state]}`} />
                      <span className="truncate">
                        {state === "join" ? `${cs!.join.length} can club` : state === "idle" ? "Free now" : state === "busy" ? `Busy to ${format(cs!.busyUntil!, "d MMM")}` : "No suggestions"}
                      </span>
                    </span>
                    {n > 0 && <span className="tabular shrink-0 rounded-full bg-[#fef3c6] px-1.5 text-[10.5px] font-bold leading-4 text-[#973c00]">{n}</span>}
                  </span>
                </button>
              );
            })}
          </div>

          {chamberId && <ChamberSummary c={c} name={nameOf(chamberId)} now={now} />}

          {c && c.join.length > 0 && (
            <Section title="Clubbing · runs alongside the running test" count={c.join.length}>
              {c.join.map((e) => (
                <ItemCard key={e.item.id} entry={e} kind="join" nameOf={nameOf} now={now} />
              ))}
            </Section>
          )}
          {c && c.start.length > 0 && (
            <Section title="Ready to start" count={c.start.length}>
              {c.start.map((e) => (
                <ItemCard key={e.item.id} entry={e} kind="start" nameOf={nameOf} now={now} />
              ))}
            </Section>
          )}
        </div>
      )}
    </Drawer>
  );
}

type Focus = "pending" | "club" | "free";

/** A figure that narrows the chamber tiles when clicked; clicking it again shows them all. */
function Stat({ label, value, tone = "text-ink", on, hint, onClick }: { label: string; value: number; tone?: string; on: boolean; hint: string; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      disabled={value === 0}
      title={value === 0 ? undefined : on ? "Show all chambers again" : hint}
      className={`group relative rounded-lg border px-3 py-2 text-left outline-none transition focus-visible:ring-2 focus-visible:ring-brand-500/40 enabled:cursor-pointer ${
        on ? "border-brand-500 bg-brand-50 ring-1 ring-brand-500" : "border-line bg-surface-2 enabled:hover:border-line-strong enabled:hover:bg-surface"
      }`}
    >
      <span className="block truncate pr-4 text-[11px] text-ink-3">{label}</span>
      <span className={`tabular block text-xl font-bold leading-tight ${tone}`}>{value}</span>
      {value > 0 && (
        <span aria-hidden className={`absolute right-2 top-2 transition ${on ? "text-brand-600" : "text-[#90a1b9] opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100"}`}>
          {on ? <X size={13} /> : <ListFilter size={13} />}
        </span>
      )}
    </button>
  );
}

/** What the selected chamber can take, in one sentence or two. */
function ChamberSummary({ c, name, now }: { c: ChamberSuggestions | undefined; name: string; now: number }) {
  const state = stateOf(c);
  const running = c?.running[0];
  const look = {
    join: { box: "border-[#ddd6fe] bg-[#f5f3ff]", icon: <Layers size={18} />, iconTone: "bg-[#ede9fe] text-[#6d28d9]" },
    idle: { box: "border-[#a4f4cf] bg-[#ecfdf5]", icon: <PlayCircle size={18} />, iconTone: "bg-[#d0fae5] text-[#007a55]" },
    busy: { box: "border-line bg-surface-2", icon: <CalendarClock size={18} />, iconTone: "bg-[#e2e8f0] text-[#45556c]" },
    none: { box: "border-line bg-surface-2", icon: <Lightbulb size={18} />, iconTone: "bg-[#e2e8f0] text-[#45556c]" },
  }[state];
  const n = suggestionCount(c);
  return (
    <div data-testid="suggest-summary" className={`flex gap-3 rounded-xl border p-3.5 ${look.box}`}>
      <span aria-hidden className={`flex size-9 shrink-0 items-center justify-center rounded-lg ${look.iconTone}`}>
        {look.icon}
      </span>
      <div className="min-w-0 text-[12.5px] leading-relaxed text-ink-2">
        <p className="text-[14px] font-semibold text-ink">{name}</p>
        {state === "join" && (
          <>
            <p>
              Running <b className="text-ink">{c!.running.map((r) => r.name).join(", ")}</b>
              {running?.endsAt != null && (
                <>
                  {" "}
                  until {formatWhen(running.endsAt, now)} ({formatDuration((running.endsAt - now) / 3_600_000)} left)
                </>
              )}
              .
            </p>
            <p>
              <b className="text-[#6d28d9]">{c!.join.length}</b> pending item{c!.join.length === 1 ? "" : "s"} can run alongside it now (clubbing)
              {c!.busyUntil != null && <> · free for other tests from {formatWhen(c!.busyUntil, now)}</>}.
            </p>
          </>
        )}
        {state === "idle" && (
          <p>
            Free now. <b className="text-[#007a55]">{n}</b> pending item{n === 1 ? "" : "s"} can start here.
          </p>
        )}
        {state === "busy" && (
          <p>
            Busy with a different test until <b className="text-ink">{formatWhen(c!.busyUntil, now)}</b>. Nothing pending can start here before then.
          </p>
        )}
        {state === "none" && <p>LG suggests no pending item for this chamber.</p>}
      </div>
    </div>
  );
}

function Section({ title, count, children }: { title: string; count: number; children: ReactNode }) {
  return (
    <section aria-label={title}>
      <h3 className="mb-2 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wide text-ink-3">
        {title}
        <span className="tabular rounded-full bg-surface-2 px-1.5 text-[10.5px] text-ink-2 ring-1 ring-line">{count}</span>
      </h3>
      <ul className="space-y-2.5">{children}</ul>
    </section>
  );
}

function Tag({ children, title }: { children: ReactNode; title?: string }) {
  return (
    <span title={title} className="inline-flex h-5 items-center whitespace-nowrap rounded-md bg-surface-2 px-1.5 text-[11px] text-ink-2 ring-1 ring-inset ring-line">
      {children}
    </span>
  );
}

/** "New today", "1 day waiting", "12 days waiting". */
const waiting = (createdAt: number, now: number) => {
  const days = Math.floor((now - createdAt) / DAY);
  return days < 1 ? "New today" : `${days} day${days === 1 ? "" : "s"} waiting`;
};

function ItemCard({ entry, kind, nameOf, now }: { entry: SuggestedItem; kind: "join" | "start"; nameOf: (id: string) => string; now: number }) {
  const { item, suggestion, joinElsewhere, freeElsewhere } = entry;
  const [open, setOpen] = useState(false);
  const part = [item.plan.partName && `${item.plan.partName}${item.plan.partNumber ? ` (${item.plan.partNumber})` : ""}`, item.plan.supplier].filter(Boolean).join(" · ");
  const names = (ids: string[]) => {
    const all = ids.map(nameOf);
    return { text: `${all.slice(0, 3).join(", ")}${all.length > 3 ? ` +${all.length - 3}` : ""}`, title: all.join(", ") };
  };
  const joinThere = names(joinElsewhere);
  const freeThere = names(freeElsewhere);
  return (
    <li data-testid={`suggest-item-${item.id}`} className="relative overflow-hidden rounded-xl border border-line bg-surface shadow-card">
      <span aria-hidden className={`absolute inset-y-0 left-0 w-1 ${kind === "join" ? "bg-[#7c3aed]" : "bg-[#12a37a]"}`} />
      <div className="py-3 pl-4 pr-3.5">
        <h4 className="text-[13.5px] font-semibold leading-snug text-ink">{item.name}</h4>
        <p className="mt-0.5 truncate text-[11.5px] text-ink-3" title={`${item.plan.name} · ${item.plan.id}`}>
          {item.plan.name} · <span className="tabular">{item.plan.id}</span>
        </p>
        <div className="mt-2 flex flex-wrap gap-1.5">
          <Tag>{item.productCategory}</Tag>
          <Tag>{item.type}</Tag>
          <Tag>
            {item.sampleQuantity} sample{item.sampleQuantity === 1 ? "" : "s"}
          </Tag>
          <Tag title={`Plan created ${formatDateTime(item.plan.createdAt, now)}`}>{waiting(item.plan.createdAt, now)}</Tag>
        </div>
        {kind === "join" && suggestion.runningTest && (
          <p className="mt-2 flex items-center gap-1.5 text-[12px] text-[#5b21b6]">
            <Layers size={13} aria-hidden className="shrink-0" />
            <span className="min-w-0">
              Runs alongside <b className="font-semibold">{suggestion.runningTest.name}</b>
              {suggestion.runningTest.endsAt != null && <> · ends {formatWhen(suggestion.runningTest.endsAt, now)}</>}
            </span>
          </p>
        )}
        {part && <p className="mt-2 truncate text-[12px] text-ink-2" title={part}>{part}</p>}
        {(item.condition || item.specification) && (
          <div className="mt-2">
            <button
              type="button"
              aria-expanded={open}
              onClick={() => setOpen((o) => !o)}
              className="inline-flex items-center gap-1 rounded text-[12px] font-medium text-brand-600 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-brand-500/40"
            >
              <ChevronDown size={13} aria-hidden className={`transition-transform ${open ? "rotate-180" : ""}`} />
              Test condition
            </button>
            {open && (
              <div className="mt-1.5 rounded-lg bg-surface-2 p-2.5 text-[12px] leading-relaxed text-ink-2 ring-1 ring-inset ring-line">
                {item.condition && <p className="mb-1 font-medium text-ink">{item.condition}</p>}
                {item.specification && <p className="whitespace-pre-line">{item.specification}</p>}
              </div>
            )}
          </div>
        )}
        {kind === "start" && joinElsewhere.length > 0 && (
          <p className="mt-2 flex items-center gap-1.5 text-[11.5px] text-[#6d28d9]" title={joinThere.title}>
            <Layers size={12} aria-hidden className="shrink-0" />
            Could also club with the identical test running in {joinThere.text}
          </p>
        )}
        {(freeElsewhere.length > 0 || (kind === "join" && joinElsewhere.length > 0)) && (
          <p className="mt-1.5 text-[11.5px] text-ink-3">
            {kind === "join" && joinElsewhere.length > 0 && <span title={joinThere.title}>Also clubbable in {joinThere.text}. </span>}
            {freeElsewhere.length > 0 && <span title={freeThere.title}>Also free now: {freeThere.text}</span>}
          </p>
        )}
      </div>
    </li>
  );
}

function Empty({ filtered, note }: { filtered: boolean; note?: string }) {
  return (
    <div className="flex flex-col items-center px-6 py-14 text-center">
      <span aria-hidden className="flex size-12 items-center justify-center rounded-2xl bg-[#fffbeb] text-[#d08700] ring-1 ring-[#fee685]">
        <Lightbulb size={22} />
      </span>
      <p className="mt-3 text-[14px] font-semibold text-ink">No pending test items</p>
      <p className="mt-1 max-w-sm text-[12.5px] text-ink-3">
        {note ??
          (filtered
            ? "No approved test plan created in this period has a Not Started item of the selected category or type."
            : "No approved test plan created in this period has items still Not Started. A longer period, such as Current Month, looks further back.")}
      </p>
    </div>
  );
}

function PanelSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading suggestions" className="space-y-5">
      <div className="grid grid-cols-3 gap-2">
        {[0, 1, 2].map((i) => (
          <div key={i} className="h-[58px] animate-pulse rounded-lg bg-surface-2" />
        ))}
      </div>
      <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-4">
        {Array.from({ length: 12 }, (_, i) => (
          <div key={i} className="h-[50px] animate-pulse rounded-lg bg-surface-2" />
        ))}
      </div>
      {[0, 1, 2].map((i) => (
        <div key={i} className="h-28 animate-pulse rounded-xl bg-surface-2" />
      ))}
    </div>
  );
}

/** The chamber to open the panel on: one with clubbing first, then a free one, then the first. */
export function firstSuggestedChamber(chambers: Chamber[], byChamber: Record<string, ChamberSuggestions>): string | null {
  return (
    chambers.find((ch) => byChamber[ch.id]?.join.length)?.id ??
    chambers.find((ch) => byChamber[ch.id]?.start.length)?.id ??
    chambers[0]?.id ??
    null
  );
}
