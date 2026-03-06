import { Card, CardBody, CardHeader, MonoKey, SectionHeader } from "@/components/ui/primitives";

export function GuideSection({
  id,
  title,
  summary,
  bullets,
}: {
  id: string;
  title: string;
  summary: string;
  bullets: string[];
}) {
  return (
    <Card id={id} className="scroll-mt-24">
      <CardHeader>
        <SectionHeader title={title} description={summary} />
      </CardHeader>
      <CardBody>
        <ul className="space-y-4">
          {bullets.map((item) => (
            <li key={item} className="flex gap-4">
              <div className="mt-2.5 size-1.5 shrink-0 rounded-full bg-indigo-500" />
              <p className="text-sm font-semibold leading-relaxed text-slate-700">
                {item.split("`").map((part, index) =>
                  index % 2 === 1 ? <MonoKey key={`${item}-${index}`}>{part}</MonoKey> : <span key={`${item}-${index}`}>{part}</span>
                )}
              </p>
            </li>
          ))}
        </ul>
      </CardBody>
    </Card>
  );
}

