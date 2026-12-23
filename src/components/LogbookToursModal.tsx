import { useState } from 'react';
import {
  X,
  Bookmark,
  NotebookPen,
  Play,
  Trash2,
  Download,
  Upload,
  Plus,
} from 'lucide-react';
import type {
  GuidedTour,
  GuidedTourStop,
  ObservationLogEntry,
} from '../types/universe';
import { formatJulianDateUtc } from '../simulation/orbitalMechanics';

type ModalTab = 'bookmarks' | 'logbook' | 'tours';

interface LogbookToursModalProps {
  open: boolean;
  onClose: () => void;
  bookmarks: string[];
  resolveObjectLabel: (objectId: string) => { name: string; subtitle: string; stop: GuidedTourStop } | null;
  logs: ObservationLogEntry[];
  tours: GuidedTour[];
  onFlyToStop: (stop: GuidedTourStop) => void;
  onRemoveBookmark: (objectId: string) => void;
  onDeleteLog: (id: string) => void;
  onCreateTourFromBookmarks: (title: string) => void;
  onDeleteTour: (id: string) => void;
  onStartTour: (tour: GuidedTour) => void;
  onExportBackup: () => void;
  onImportBackup: (rawJson: string) => { ok: boolean; message: string };
}

export function LogbookToursModal({
  open,
  onClose,
  bookmarks,
  resolveObjectLabel,
  logs,
  tours,
  onFlyToStop,
  onRemoveBookmark,
  onDeleteLog,
  onCreateTourFromBookmarks,
  onDeleteTour,
  onStartTour,
  onExportBackup,
  onImportBackup,
}: LogbookToursModalProps) {
  const [tab, setTab] = useState<ModalTab>('tours');
  const [newTourTitle, setNewTourTitle] = useState('');
  const [importStatus, setImportStatus] = useState<string | null>(null);

  if (!open) return null;

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const res = onImportBackup(text);
      setImportStatus(res.message);
      window.setTimeout(() => setImportStatus(null), 3500);
    } catch {
      setImportStatus('Unable to read selected JSON file.');
    }
    e.target.value = '';
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
      onClick={onClose}
      data-testid="logbook-modal"
    >
      <div
        className="flex max-h-[82vh] w-full max-w-[660px] flex-col overflow-hidden rounded-xl border border-slate-600/45 bg-[rgba(10,14,24,0.97)] text-slate-100 shadow-[0_32px_90px_-20px_rgba(0,0,0,0.95)]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3.5">
          <div>
            <h2 className="font-[family-name:var(--font-display)] text-[18px] font-semibold text-slate-50">
              Observatory Logbook & Guided Tours
            </h2>
            <p className="text-[11px] text-slate-400">
              Saved locally in your browser · export or import JSON anytime
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onExportBackup}
              className="flex items-center gap-1 rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-slate-200 hover:border-sky-500/50 cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
              Export
            </button>
            <label className="flex cursor-pointer items-center gap-1 rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-slate-200 hover:border-sky-500/50">
              <Upload className="h-3.5 w-3.5" />
              Import
              <input type="file" accept="application/json" onChange={handleFileChange} className="hidden" />
            </label>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close logbook"
              className="ml-1 rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-white cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {importStatus && (
          <div className="border-b border-sky-500/30 bg-sky-500/10 px-5 py-1.5 text-[11px] text-sky-200">
            {importStatus}
          </div>
        )}

        {/* Tabs */}
        <div className="flex border-b border-slate-800 px-5">
          {(
            [
              { id: 'tours', label: `Guided Tours (${tours.length})`, icon: Play },
              { id: 'bookmarks', label: `Bookmarks (${bookmarks.length})`, icon: Bookmark },
              { id: 'logbook', label: `Notes (${logs.length})`, icon: NotebookPen },
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`flex items-center gap-1.5 border-b-2 px-3 py-2.5 text-[11.5px] font-medium transition-colors cursor-pointer ${
                  tab === t.id
                    ? 'border-sky-400 text-slate-50'
                    : 'border-transparent text-slate-400 hover:text-slate-200'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {t.label}
              </button>
            );
          })}
        </div>

        {/* Body */}
        <div className="orrery-scroll overflow-y-auto p-5">
          {tab === 'tours' && (
            <div className="space-y-3">
              {tours.map((tour) => (
                <div
                  key={tour.id}
                  className="flex items-start justify-between gap-4 rounded-lg border border-slate-800 bg-[#070b15] p-3.5"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-[13.5px] font-semibold text-slate-100">{tour.title}</span>
                      <span className="font-mono text-[10px] uppercase tracking-[0.06em] text-slate-500">
                        {tour.stops.length} stops
                      </span>
                    </div>
                    <p className="mt-1 text-[11.5px] leading-[1.45] text-slate-400">{tour.description}</p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        onStartTour(tour);
                        onClose();
                      }}
                      className="flex items-center gap-1.5 rounded border border-sky-500/45 bg-sky-500/15 px-3 py-1.5 text-[11.5px] font-medium text-sky-200 hover:bg-sky-500/25 cursor-pointer"
                    >
                      <Play className="h-3 w-3" />
                      Play
                    </button>
                    {!tour.isBuiltIn && (
                      <button
                        type="button"
                        onClick={() => onDeleteTour(tour.id)}
                        className="rounded border border-slate-700 p-1.5 text-slate-400 hover:border-rose-500/50 hover:text-rose-300 cursor-pointer"
                        aria-label={`Delete ${tour.title}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))}

              {/* Custom tour builder */}
              <div className="mt-4 border-t border-slate-800 pt-4">
                <div className="mb-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-400">
                  Build Custom Tour from Bookmarks ({bookmarks.length})
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={newTourTitle}
                    onChange={(e) => setNewTourTitle(e.target.value)}
                    placeholder="My Deep-Space Route…"
                    className="flex-1 rounded border border-slate-700 bg-[#060912] px-3 py-1.5 text-[12px] text-slate-100 placeholder-slate-500 focus:border-sky-500 focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={bookmarks.length === 0 || !newTourTitle.trim()}
                    onClick={() => {
                      onCreateTourFromBookmarks(newTourTitle.trim());
                      setNewTourTitle('');
                    }}
                    className="flex items-center gap-1.5 rounded border border-amber-500/40 bg-amber-500/15 px-3 py-1.5 text-[11.5px] font-medium text-amber-200 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Save Tour
                  </button>
                </div>
              </div>
            </div>
          )}

          {tab === 'bookmarks' && (
            <div className="space-y-1.5">
              {bookmarks.length === 0 ? (
                <div className="py-10 text-center text-[12px] text-slate-400">
                  No bookmarks yet. Open any satellite, planet, star, or galaxy and click the bookmark icon.
                </div>
              ) : (
                bookmarks.map((id) => {
                  const resolved = resolveObjectLabel(id);
                  if (!resolved) return null;
                  return (
                    <div
                      key={id}
                      className="flex items-center justify-between gap-3 rounded-lg border border-slate-800 bg-[#070b15] px-3 py-2.5"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          onFlyToStop(resolved.stop);
                          onClose();
                        }}
                        className="min-w-0 flex-1 text-left cursor-pointer"
                      >
                        <div className="truncate text-[12.5px] font-medium text-slate-100 hover:text-sky-300">
                          {resolved.name}
                        </div>
                        <div className="truncate font-mono text-[10.5px] text-slate-400">
                          {resolved.subtitle}
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => onRemoveBookmark(id)}
                        className="rounded p-1.5 text-slate-500 hover:bg-slate-800 hover:text-rose-300 cursor-pointer"
                        aria-label="Remove bookmark"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          )}

          {tab === 'logbook' && (
            <div className="space-y-2">
              {logs.length === 0 ? (
                <div className="py-10 text-center text-[12px] text-slate-400">
                  No observation notes saved yet. Open an object’s Sources tab to record observations.
                </div>
              ) : (
                logs.map((entry) => (
                  <div
                    key={entry.id}
                    className="rounded-lg border border-slate-800 bg-[#070b15] p-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className="text-[12.5px] font-semibold text-slate-100">
                          {entry.objectName}
                        </span>
                        <span className="ml-2 font-mono text-[10px] text-slate-500">
                          {formatJulianDateUtc(entry.epochJd)}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => onDeleteLog(entry.id)}
                        className="rounded p-1 text-slate-500 hover:text-rose-300 cursor-pointer"
                        aria-label="Delete note"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <p className="mt-1.5 text-[12px] leading-[1.5] text-slate-300">{entry.note}</p>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
