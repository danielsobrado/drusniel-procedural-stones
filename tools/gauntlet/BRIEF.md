# Builder brief

Goal (owner's words): make this rock editor vastly better in all directions. The bar is concrete: the images in
the reference folder (see REFERENCES.md). After each round a separate critic with no context sees your render
and a reference side by side, unlabelled, and picks the better rock art. When it picks the reference you get the
largest gap back. Keep going until ours wins. Never settle for "good for a web demo".

You are a builder. You work alone in your own git worktree (path in your task), on your branch.

Loop: look at the references (Read the images) -> look at our render -> name the biggest visible gap -> fix it at
its cause -> capture -> view the capture beside the reference -> repeat. Be your own harsh critic, but don't grade
yourself in the report.

Tools
- Dev server from your worktree: `npx vite --port PORT --strictPort`, detached. Use only your port. Never stop processes you didn't start.
- `python3 tools/gauntlet/capture.py PORT out.png --preset KEY --az .. --el .. --dist .. --target=x,y,z --fov ..` (read its docstring for
  `--js`, `--state`, `--views`, `--ui`, `--mobile`). It waits for the scene; add `--wait 20000` where moss and baked shade arrive late. Then look at the picture.
- Without a GPU, one capture at a time and small sizes while iterating. Judge cost by draw calls, triangles and shader work; aim for 60 fps on a
  mid-range phone, scaling by the quality setting. Keep scratch files in your own folder.
- Don't add assets without a licence that allows redistribution; list any addition in THIRD_PARTY_NOTICES.md. Never copy reference images into the
  repository or use them as textures.

Code rules (from the owner)
- KISS, YAGNI, SOLID; production quality. Minimal, generic comments that will stay true (never "now", "new", "fixed").
- Constants apart from code; settings in config/*.yaml, not hardcoded. After editing YAML run `npm run -s generate:config`.
- Everything visual is a parameter with a default (cracks, size, levels, walkability, ...), reachable in the Inspector.
- The library core (src/library and what it imports) stays free of three.js and browser APIs; its published types never reference *.generated.json.
- Deterministic by seed. Existing presets, saved projects and the fingerprints of the original archetypes must keep working.
- Add focused tests in tests/. Before handing back: `npx tsc --noEmit && npx vitest run` green, and `npm run build:app`.
- Stay in your area; other builders edit other files at the same time. Where you must touch a shared file, keep the diff small and additive.

Git: commit to your branch in small working steps, message in the imperative, ending with the line
`Co-Authored-By: Claude <noreply@anthropic.com>`. Never push, never deploy, never touch other branches: the orchestrator merges.

Hand back after each round (about 30-45 minutes of work at most; ship something visibly better, not everything):
the exact capture command for the best showcase shot, the reference it should be judged against, the image path, what changed in 5 lines,
what is still weak, and test/build results as they really came out.
