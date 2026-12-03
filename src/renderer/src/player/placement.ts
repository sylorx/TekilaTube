// ============================================================================
// The player lives in ONE persistent DOM node (the "host"). React renders the
// player surface into it through a portal and the host node itself is moved
// between the PlayerSlot (page mode), the floating mini frame and a hidden
// parking spot. Moving the node with appendChild keeps the <video> element,
// its MediaSource and the shaka instance alive (no remount, no reload).
// ============================================================================

let hostEl: HTMLDivElement | null = null
let parkingEl: HTMLElement | null = null

export function getHostElement(): HTMLDivElement {
  if (!hostEl) {
    hostEl = document.createElement('div')
    hostEl.setAttribute('data-player-host', '')
  }
  return hostEl
}

export function setParkingElement(el: HTMLElement | null): void {
  parkingEl = el
}

/** Move the host into `target` (or the parking spot when null). Never exits/enters the document twice. */
export function placeHost(target: HTMLElement | null): void {
  const host = getHostElement()
  const dest = target ?? parkingEl
  if (!dest || host.parentElement === dest) return
  // A fullscreen element that is moved loses fullscreen; leave it where it is.
  if (document.fullscreenElement && host.contains(document.fullscreenElement)) return
  dest.appendChild(host)
}

/** Called by containers that are about to unmount: rescue the host before React removes them. */
export function parkIfInside(container: HTMLElement): void {
  if (hostEl && container.contains(hostEl)) placeHost(null)
}
