# 0019. No bundled AI model

**Status:** Accepted
**Date:** 2026-12-14
**Supersedes:** [0016](0016-bundled-summarization-model.md)

## Context

Record 0016 planned to ship `Qwen/Qwen3.5-0.8B` over WebLLM and WebGPU as the zero-setup summary
provider for Chromium browsers. The download was about 437 MB, with about 1.6 GB of GPU memory at
run time. The model was never built, bundled, or measured in the extension.

The model that already works is the user's local Ollama model. A 0.8B model is weaker than the
Ollama model used for summaries, and the bundled path would add a second runtime, a large download,
and a WebGPU requirement. There is no measured quality or completion gain to justify that cost.

## Decision

The extension ships no AI model and downloads no model weights.

- Summaries and the local policy report use only the user's Ollama server at
  `http://localhost:11434`.
- The manifest needs HTTPS for policy pages and HTTP only for localhost. It does not need
  `wasm-unsafe-eval` or a model-weight host.
- `ROADMAP.md` no longer plans a bundled model, and no feature may add one without a new record and
  measured evidence that the local model is not enough.
- Policy ratings still do not change the score without Gate B calibration.

## Consequences

- A user without Ollama does not get AI summaries. Core scoring, the ledger, and warnings do not
  depend on AI and continue to work.
- The extension stays smaller and has one AI provider to test and disclose.
- Record 0016 is superseded and kept for history. Its WebGPU implementation plan is not active.
