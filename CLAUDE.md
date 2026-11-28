This is CLAUDE.md


## Documentation Maintenance

- **Update on Major Changes:** Revise documentation within the same PR for new/modified endpoints, data models, pipelines, background jobs, configs, or core modules.
- **Skip Trivial Edits:** Do not update docs for bug fixes, code refactoring, variable renames, formatting, or test-only updates.
- **Keep it Ultra-Compact:** Write a few short, high-level bullets detailing *what* it is, *where* it lives, and *non-obvious constraints*. Skip self-explanatory code logic.
- **Strict `docs/` Structure:** Keep all documentation strictly inside `docs/` with this layout:
  - [`docs/MAIN.md`](docs/MAIN.md): Root index and high-level entry point for the project.
  - `docs/main/*.md`: System-wide guides (e.g., `architecture.md`, `setup.md`, `deployment.md`).
  - `docs/<module>/*.md`: Domain or module-specific documentation.
- **Link & Sync Files:** Summarize substantial changes in [`docs/MAIN.md`](docs/MAIN.md) and link directly to the relevant `docs/main/*.md` or `docs/<module>/*.md` files. Always update the root index and child docs together.