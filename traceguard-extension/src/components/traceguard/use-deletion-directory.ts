import * as React from "react"

import { captureError } from "@/lib/diagnostics"
import { loadDeletionDirectory, type DeletionDirectory } from "@/lib/deletion-directory"

export type DeletionDirectoryState =
  | { status: "loading" }
  | { status: "ready"; directory: DeletionDirectory }
  | { status: "error" }

/**
 * Loads the bundled account deletion directory once for a surface, with a
 * visible error state and a retry. A failure is reported through diagnostics,
 * and the caller still lets the user prepare a generic request without it.
 */
export function useDeletionDirectory() {
  const [state, setState] = React.useState<DeletionDirectoryState>({ status: "loading" })
  const [attempt, setAttempt] = React.useState(0)

  React.useEffect(() => {
    let active = true
    loadDeletionDirectory()
      .then(directory => {
        if (active) setState({ status: "ready", directory })
      })
      .catch(error => {
        captureError("dashboard", error, "deletion_directory_load_failed")
        if (active) setState({ status: "error" })
      })
    return () => {
      active = false
    }
  }, [attempt])

  const retry = React.useCallback(() => {
    setState({ status: "loading" })
    setAttempt(previous => previous + 1)
  }, [])

  return { state, retry }
}
