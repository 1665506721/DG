"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";

import { useLocale } from "@/components/locale-provider";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { API_BASE, createPlaybook, getPlaybooks, patchPlaybook } from "@/lib/api";
import { useAdminToken } from "@/lib/use-admin-token";

export default function PlaybooksPage() {
  const { token, loading } = useAdminToken();
  const { locale } = useLocale();
  const text = locale === "zh"
    ? {
        title: "话术",
        create: "创建话术",
        select: "选择",
        activate: "激活",
        publish: "发布新版本",
        stageLabel: "阶段标签（qualify）",
      }
    : {
        title: "Playbooks",
        create: "Create Playbook",
        select: "Select",
        activate: "Activate",
        publish: "Publish New Version",
        stageLabel: "Stage label for qualify",
      };

  const [items, setItems] = useState<Array<Record<string, unknown>>>([]);
  const [newName, setNewName] = useState("Sales Playbook");
  const [selectedPlaybookId, setSelectedPlaybookId] = useState<number | null>(null);
  const [stageLabel, setStageLabel] = useState("Qualified");
  const [status, setStatus] = useState("");

  const refresh = () => {
    if (!token) return;
    getPlaybooks(token)
      .then((rows) => {
        setItems(rows);
        if (rows.length === 0) {
          setSelectedPlaybookId(null);
          return;
        }
        const active = rows.find((item) => item.is_active === true);
        const fallbackId = Number(active?.id ?? rows[0].id);
        setSelectedPlaybookId((current) => (current && rows.some((item) => Number(item.id) === current) ? current : fallbackId));
      })
      .catch(() => {
        setItems([]);
        setSelectedPlaybookId(null);
      });
  };

  useEffect(() => {
    refresh();
  }, [token]);

  const selectedPlaybook = useMemo(
    () => items.find((item) => Number(item.id) === selectedPlaybookId) ?? null,
    [items, selectedPlaybookId]
  );

  const create = async (event: FormEvent) => {
    event.preventDefault();
    if (!token || !newName.trim()) return;
    try {
      await createPlaybook(token, {
        name: newName.trim(),
        is_active: items.length === 0,
        config_json: {
          stages: [
            { key: "new", label: "New" },
            { key: "qualify", label: "Qualify" },
            { key: "recommend", label: "Recommend" },
            { key: "objection", label: "Objection" },
            { key: "close", label: "Close" },
            { key: "followup", label: "Followup" },
            { key: "lost", label: "Lost" },
          ],
        },
      });
      setStatus(locale === "zh" ? "话术已创建" : "Playbook created");
      setNewName("Sales Playbook");
      refresh();
    } catch {
      setStatus(locale === "zh" ? "创建失败" : "Create failed");
    }
  };

  const activate = async (playbookId: number) => {
    if (!token) return;
    try {
      await patchPlaybook(token, playbookId, { is_active: true });
      setStatus(locale === "zh" ? `已激活 #${playbookId}` : `Activated playbook #${playbookId}`);
      refresh();
    } catch {
      setStatus(locale === "zh" ? "激活失败" : "Activation failed");
    }
  };

  const publish = async (event: FormEvent) => {
    event.preventDefault();
    if (!token || !selectedPlaybookId) return;

    const payload = {
      config_json: {
        stages: [
          { key: "new", label: "New" },
          { key: "qualify", label: stageLabel },
          { key: "recommend", label: "Recommend" },
          { key: "objection", label: "Objection" },
          { key: "close", label: "Close" },
          { key: "followup", label: "Followup" },
          { key: "lost", label: "Lost" },
        ],
      },
    };

    const res = await fetch(`${API_BASE}/api/playbooks/${selectedPlaybookId}/publish`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (res.ok) {
      setStatus(locale === "zh" ? `已发布版本 ${String(data.version)}` : `Published version ${String(data.version)}`);
      refresh();
    } else {
      setStatus(String(data.detail ?? "Publish failed"));
    }
  };

  if (loading) return <p>{locale === "zh" ? "加载中..." : "Loading..."}</p>;

  return (
    <>
      <h1 className="text-2xl font-semibold">{text.title}</h1>
      <Card>
        <h2 className="mb-2 text-lg font-medium">{text.create}</h2>
        <form className="flex items-center gap-2" onSubmit={create}>
          <Input value={newName} onChange={(event) => setNewName(event.target.value)} placeholder="Playbook name" />
          <Button type="submit">{text.create}</Button>
        </form>
      </Card>
      <Card>
        <ul className="space-y-2 text-sm">
          {items.map((item) => {
            const playbookId = Number(item.id);
            const isActive = item.is_active === true;
            return (
              <li key={String(item.id)} className="rounded-md border p-3">
                <p className="font-medium">{String(item.name)}</p>
                <p className="text-slate-500">Active: {String(isActive)}</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  <Button
                    type="button"
                    className={selectedPlaybookId === playbookId ? "" : "border border-slate-300 bg-white text-slate-700"}
                    onClick={() => setSelectedPlaybookId(playbookId)}
                  >
                    {text.select}
                  </Button>
                  {!isActive ? (
                    <Button
                      type="button"
                      className="border border-slate-300 bg-white text-slate-700"
                      onClick={() => activate(playbookId)}
                    >
                      {text.activate}
                    </Button>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      </Card>
      <Card>
        <h2 className="mb-2 text-lg font-medium">{text.publish}</h2>
        <p className="mb-2 text-sm text-slate-600">
          Selected: {selectedPlaybook ? `${String(selectedPlaybook.name)} (#${String(selectedPlaybook.id)})` : "-"}
        </p>
        <form className="flex items-center gap-2" onSubmit={publish}>
          <Input
            value={stageLabel}
            onChange={(event) => setStageLabel(event.target.value)}
            placeholder={text.stageLabel}
          />
          <Button type="submit" disabled={!selectedPlaybookId}>
            {text.publish}
          </Button>
        </form>
        <p className="mt-2 text-sm text-slate-600">{status}</p>
      </Card>
    </>
  );
}
