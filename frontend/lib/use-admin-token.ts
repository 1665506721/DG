"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

export function useAdminToken() {
  const [token, setToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const router = useRouter();

  useEffect(() => {
    const value = localStorage.getItem("admin_token");
    if (!value) {
      router.push("/");
      return;
    }
    setToken(value);
    setLoading(false);
  }, [router]);

  return { token, loading };
}
