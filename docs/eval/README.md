# RAG Eval Miniset
1. Run: `cd backend && python -m app.eval.run_eval --k 5`
2. Stable demo path: `docker compose -f infra/docker-compose.yml exec backend python -m app.eval.run_eval --k 5`
3. Dataset file: `backend/app/eval/miniset.json` (12 samples).
4. Each sample has `query` + `expect` (currently `source_contains`).
5. Script rebuilds an eval-only corpus (`source` prefix: `eval:miniset:*`) before scoring.
6. Output includes total, top-1, top-k, hit rates, and failed cases with candidates.
7. Hash mode works by default.
8. If `EMBEDDING_PROVIDER=openai` and key is available, eval uses openai vectors.
9. If openai is unavailable, it auto-falls back to hash and prints a note.
10. Add new samples by appending JSON entries in `miniset.json`.
