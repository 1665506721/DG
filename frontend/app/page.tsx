"use client";

import { FormEvent, useMemo, useState } from "react";
import { useRouter } from "next/navigation";

import { useLocale } from "@/components/locale-provider";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { apiLogin } from "@/lib/api";

export default function HomePage() {
  const [username, setUsername] = useState("admin");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const router = useRouter();
  const { locale, t } = useLocale();

  const localizedError = useMemo(() => {
    if (!error) return null;
    return locale === "zh" ? "登录失败，请检查账号或密码" : error;
  }, [error, locale]);

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const token = await apiLogin(username, password);
      localStorage.setItem("admin_token", token);
      router.push("/workbench");
    } catch (err) {
      setError(err instanceof Error ? err.message : t("login.failed"));
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="mx-auto max-w-md p-6 pt-24">
      <Card>
        <h1 className="mb-4 text-xl font-semibold">{t("login.title")}</h1>
        <form className="space-y-3" onSubmit={onSubmit}>
          <div>
            <label className="mb-1 block text-sm">{t("login.username")}</label>
            <Input value={username} onChange={(e) => setUsername(e.target.value)} />
          </div>
          <div>
            <label className="mb-1 block text-sm">{t("login.password")}</label>
            <Input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Enter admin password" />
          </div>
          {localizedError && <p className="text-sm text-red-600">{localizedError}</p>}
          <Button disabled={loading} type="submit">
            {loading ? t("login.signing_in") : t("login.sign_in")}
          </Button>
        </form>
      </Card>
    </main>
  );
}
