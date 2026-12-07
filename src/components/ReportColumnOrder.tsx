"use client";

import { useCallback, useEffect, useState } from "react";

interface Props {
  available: { key: string; label: string }[];
  initial: string[];
  name: string;
  onChange?: (keys: string[]) => void;
}

/** Column picker with move up/down controls and optional drag reordering (accessible primary path). */
export function ReportColumnOrder({ available, initial, name, onChange }: Props) {
  const [order, setOrder] = useState(() => initial.filter((k) => available.some((c) => c.key === k)));
  const unused = available.filter((c) => !order.includes(c.key));

  useEffect(() => {
    onChange?.(order);
  }, [order, onChange]);

  const move = useCallback((index: number, dir: -1 | 1) => {
    setOrder((prev) => {
      const next = [...prev];
      const target = index + dir;
      if (target < 0 || target >= next.length) return prev;
      const tmp = next[index]!;
      next[index] = next[target]!;
      next[target] = tmp;
      return next;
    });
  }, []);

  const add = (key: string) => setOrder((prev) => [...prev, key]);
  const remove = (key: string) => setOrder((prev) => prev.filter((k) => k !== key));

  return (
    <div>
      <input type="hidden" name={name} value={JSON.stringify(order)} />
      <p className="label mb-1">Columns in output order</p>
      <ul className="space-y-1" aria-label="Selected columns">
        {order.map((key, index) => {
          const col = available.find((c) => c.key === key);
          return (
            <li
              key={key}
              className="flex items-center gap-2 rounded border border-line px-2 py-1"
              draggable
              onDragStart={(e) => {
                e.dataTransfer.setData("text/plain", key);
              }}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                const dragged = e.dataTransfer.getData("text/plain");
                if (!dragged || dragged === key) return;
                setOrder((prev) => {
                  const without = prev.filter((k) => k !== dragged);
                  const at = without.indexOf(key);
                  const next = [...without];
                  next.splice(at, 0, dragged);
                  return next;
                });
              }}
            >
              <span className="flex-1">{col?.label ?? key}</span>
              <button type="button" className="btn btn-sm" disabled={index === 0} onClick={() => move(index, -1)} aria-label={`Move ${col?.label ?? key} up`}>
                Up
              </button>
              <button type="button" className="btn btn-sm" disabled={index === order.length - 1} onClick={() => move(index, 1)} aria-label={`Move ${col?.label ?? key} down`}>
                Down
              </button>
              <button type="button" className="btn btn-sm" onClick={() => remove(key)} aria-label={`Remove ${col?.label ?? key}`}>
                Remove
              </button>
            </li>
          );
        })}
      </ul>
      {unused.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-2">
          {unused.map((c) => (
            <button key={c.key} type="button" className="btn btn-sm" onClick={() => add(c.key)}>
              Add {c.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}