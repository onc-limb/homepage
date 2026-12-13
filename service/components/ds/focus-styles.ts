// Shared by TextLink, LogList and DoorButton so the keyboard focus ring is defined in one place.
export const FOCUS_RING =
    "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ds-link"
// For an element that fills the screen: the ring is drawn inside it, since outside it would be off the screen.
export const FOCUS_RING_INSET =
    "focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-ds-link"
