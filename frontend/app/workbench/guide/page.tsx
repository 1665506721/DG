"use client";

import Link from "next/link";

import { Badge, Card, CardBody, CardHeader, SectionHeader } from "@/components/ui/primitives";
import { useLocale } from "@/components/locale-provider";

import { GuideSection } from "./components/GuideSection";
import { getGuideContent } from "./content";

export default function GuidePage() {
  const { t, locale } = useLocale();
  const content = getGuideContent(locale);

  return (
    <div className="space-y-4 p-6">
      <header className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-3xl font-black tracking-tight text-slate-900">{content.title}</h1>
          <Badge variant="info" className="bg-indigo-50 text-indigo-600 border-none px-3 py-1 font-bold">{t("guide.badge")}</Badge>
        </div>
        <p className="text-sm font-semibold text-slate-500">{content.subtitle}</p>
      </header>

      <Card>
        <CardHeader>
          <SectionHeader title={t("guide.toc_title")} />
        </CardHeader>
        <CardBody className="flex flex-wrap gap-2">
          {content.toc.map((item) => (
            <Link
              key={item.id}
              href={`#${item.id}`}
              className="rounded-xl border border-slate-100 bg-white px-4 py-2 text-xs font-bold text-slate-600 shadow-sm transition-all hover:bg-slate-50 hover:border-indigo-200 hover:text-indigo-600"
            >
              {item.label}
            </Link>
          ))}
        </CardBody>
      </Card>

      <GuideSection
        id={content.quickStart.id}
        title={content.quickStart.title}
        summary={content.quickStart.summary}
        bullets={content.quickStart.bullets}
      />
      <GuideSection
        id={content.operationPath.id}
        title={content.operationPath.title}
        summary={content.operationPath.summary}
        bullets={content.operationPath.bullets}
      />

      <Card id="modules" className="scroll-mt-24">
        <CardHeader>
          <SectionHeader title={content.modulesTitle} />
        </CardHeader>
        <CardBody className="space-y-3">
          {content.modules.map((module) => (
            <div key={module.title} className="rounded-[1.5rem] border border-slate-50 bg-slate-50/30 p-6 transition-all hover:bg-white hover:shadow-premium group">
              <p className="text-base font-black text-slate-900 group-hover:text-indigo-600 transition-colors">{module.title}</p>
              <p className="mt-2 text-xs font-bold text-slate-500">{module.purpose}</p>
              <ul className="mt-4 space-y-2">
                {module.actions.map((action) => (
                  <li key={action} className="flex items-center gap-3 text-sm font-semibold text-slate-700">
                    <div className="size-1.5 rounded-full bg-indigo-500" />
                    {action}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </CardBody>
      </Card>

      <GuideSection
        id={content.businessLoop.id}
        title={content.businessLoop.title}
        summary={content.businessLoop.summary}
        bullets={content.businessLoop.bullets}
      />
      <GuideSection
        id={content.troubleshooting.id}
        title={content.troubleshooting.title}
        summary={content.troubleshooting.summary}
        bullets={content.troubleshooting.bullets}
      />
    </div>
  );
}
