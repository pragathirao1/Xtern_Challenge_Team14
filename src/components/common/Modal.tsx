"use client";

import { ReactNode } from "react";

// Basic centered modal with backdrop. Used for create/order flows later.
type ModalProps = {
  title: string;
  open: boolean;
  onClose: () => void;
  children: ReactNode;
};

export function Modal({ title, open, onClose, children }: ModalProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/15 px-4 py-6"
      aria-modal="true"
      role="dialog"
      aria-labelledby="modal-title"
    >
      <div className="w-full max-w-3xl rounded-2xl border border-slate-300 bg-white p-5 shadow-2xl sm:p-6">
        <div className="mb-4 flex items-center justify-between gap-2 border-b border-slate-200 pb-3">
          <h2
            id="modal-title"
            className="text-base font-semibold text-slate-900"
          >
            {title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-100"
            aria-label="Close dialog"
          >
            Close
          </button>
        </div>
        <div className="max-h-[75vh] space-y-4 overflow-y-auto text-base text-slate-900">
          {children}
        </div>
      </div>
    </div>
  );
}

