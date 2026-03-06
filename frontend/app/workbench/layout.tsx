"use client";

import {
  BarChart3,
  BookOpen,
  Compass,
  FileText,
  Hash,
  LayoutDashboard,
  Library,
  LogOut,
  MessageSquare,
  Settings,
  Users,
  Wrench,
  Zap,
} from "lucide-react";
import { AnimatePresence, motion } from "framer-motion";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useLocale } from "@/components/locale-provider";

const menuGroups = [
  {
    title: "Insights",
    items: [
      { href: "/workbench/overview", key: "nav.overview", icon: LayoutDashboard },
      { href: "/workbench/dashboard", key: "nav.dashboard", icon: BarChart3 },
      { href: "/workbench/qa-logs", key: "nav.qa_logs", icon: FileText },
    ],
  },
  {
    title: "Engagement",
    items: [
      { href: "/workbench/leads", key: "nav.leads", icon: Users },
      { href: "/workbench/conversations", key: "nav.conversations", icon: MessageSquare },
      { href: "/workbench/channels", key: "nav.channels", icon: Hash },
    ],
  },
  {
    title: "Knowledge",
    items: [
      { href: "/workbench/library", key: "nav.library", icon: Library },
      { href: "/workbench/playbooks", key: "nav.playbooks", icon: BookOpen },
      { href: "/workbench/guide", key: "nav.guide", icon: Compass },
    ],
  },
  {
    title: "System",
    items: [
      { href: "/workbench/tools", key: "nav.tools", icon: Wrench },
      { href: "/workbench/automations", key: "nav.automations", icon: Zap },
      { href: "/workbench/settings", key: "nav.settings", icon: Settings },
    ],
  },
];

export default function WorkbenchLayout({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { t, locale } = useLocale();

  return (
    <main className="flex h-screen w-full overflow-hidden bg-slate-50/50 p-6 gap-6">
      <aside className="panel flex w-80 flex-col workbench-sidebar shrink-0 h-full overflow-y-auto custom-scrollbar">
        <motion.div
          initial={{ opacity: 0, x: -20 }}
          animate={{ opacity: 1, x: 0 }}
          className="mb-10 px-4 pt-2"
        >
          <div className="flex items-center gap-3">
            <div className="size-10 rounded-xl bg-white flex items-center justify-center shadow-lg shadow-black/20">
              <Zap className="size-6 text-slate-900 fill-slate-900" />
            </div>
            <div>
              <h2 className="text-xl font-black tracking-tighter text-white">
                NexusSales AI
              </h2>
              <p className="text-[10px] font-bold uppercase tracking-widest text-slate-500">
                {t("nav.workbench")}
              </p>
            </div>
          </div>
        </motion.div>

        <nav className="flex-1 space-y-6">
          {menuGroups.map((group, idx) => (
            <motion.div
              key={group.title}
              className="space-y-2"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.1 + idx * 0.05 }}
            >
              <h3 className="sidebar-heading">
                {group.title}
              </h3>
              <div className="space-y-0.5">
                {group.items.map((item) => {
                  const isActive =
                    pathname === item.href ||
                    (item.href === "/workbench/conversations" && pathname.startsWith("/workbench/replay"));
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      className={cn(
                        "nav-link",
                        isActive ? "nav-link-active" : "nav-link-inactive"
                      )}
                    >
                      <item.icon className={cn("size-4", isActive ? "text-slate-900" : "text-slate-400")} />
                      <span>{t(item.key)}</span>
                    </Link>
                  );
                })}
              </div>
            </motion.div>
          ))}
        </nav>

        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 0.5 }}
          className="mt-10 border-t border-slate-800 pt-6"
        >
          <Button
            variant="ghost"
            className="w-full justify-start gap-4 px-4 text-slate-400 font-bold hover:text-rose-400 hover:bg-rose-400/10 transition-all rounded-xl"
            onClick={() => {
              localStorage.removeItem("admin_token");
              router.push("/");
            }}
          >
            <LogOut className="size-4" />
            {t("common.sign_out")}
          </Button>
        </motion.div>
      </aside>

      <section className="flex-1 flex flex-col h-full overflow-hidden relative">
        <div className="flex-1 overflow-y-auto custom-scrollbar pr-2">
          <AnimatePresence mode="wait">
            <motion.div
              key={pathname}
              initial={{ opacity: 0, y: 10, filter: "blur(10px)" }}
              animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
              exit={{ opacity: 0, y: -10, filter: "blur(10px)" }}
              transition={{ duration: 0.2, ease: "easeOut" }}
              className="flex flex-col gap-6"
            >
              {children}
            </motion.div>
          </AnimatePresence>
        </div>
      </section>
    </main>
  );
}

