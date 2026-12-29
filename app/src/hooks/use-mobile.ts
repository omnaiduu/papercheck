import { useSyncExternalStore } from "react"

const query = "(max-width: 767px)"
const subscribe = (changed: () => void) => {
  const list = window.matchMedia(query)
  list.addEventListener("change", changed)
  return () => list.removeEventListener("change", changed)
}
export const useIsMobile = () =>
  useSyncExternalStore(subscribe, () => window.matchMedia(query).matches)
