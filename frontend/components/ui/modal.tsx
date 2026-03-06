"use client";

import { X } from "lucide-react";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/utils";

interface ModalProps {
    isOpen: boolean;
    onClose: () => void;
    title: string;
    children: React.ReactNode;
    className?: string;
}

export function Modal({ isOpen, onClose, title, children, className }: ModalProps) {
    const [mounted, setMounted] = useState(false);

    useEffect(() => {
        setMounted(true);
        if (isOpen) {
            document.body.style.overflow = "hidden";
        } else {
            document.body.style.overflow = "unset";
        }
        return () => {
            document.body.style.overflow = "unset";
        };
    }, [isOpen]);

    if (!mounted || !isOpen) return null;

    return createPortal(
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 sm:p-6">
            <div
                className="absolute inset-0 bg-slate-900/40 backdrop-blur-sm transition-opacity"
                onClick={onClose}
            />
            <div
                className={cn(
                    "relative w-full max-w-lg transform overflow-hidden rounded-[2.5rem] bg-white p-8 shadow-2xl transition-all border border-slate-100",
                    className
                )}
            >
                <div className="flex items-center justify-between mb-8">
                    <h2 className="text-2xl font-black tracking-tight text-slate-900">{title}</h2>
                    <button
                        onClick={onClose}
                        className="rounded-2xl p-2 text-slate-400 hover:bg-slate-50 hover:text-slate-900 transition-all"
                    >
                        <X className="size-6" />
                    </button>
                </div>
                <div className="custom-scrollbar max-h-[70vh] overflow-y-auto pr-2">
                    {children}
                </div>
            </div>
        </div>,
        document.body
    );
}
