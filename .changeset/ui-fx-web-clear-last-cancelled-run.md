---
'@flare-engine/ui-fx': patch
---

On the web, the FX canvas is now cleared when the last snapshot run of a host ends with a frame of its own still drawn. Before, cancelling a snapshot `enter` after its handoff, as an element does when it unmounts part-way through its enter, stopped the frame loop and left the last frame of the effect on the overlay until another snapshot effect ran on that host. The same held for a run that failed while drawing its last frame, and for an enter cancelled from the `onEnd` of a run that ended in the same frame.

The canvas is cleared and flushed once, when the run ends. Nothing is cleared while another run still draws, since its next frame clears the canvas anyway, nor when the canvas holds nothing a run drew. A lost WebGL context is cleared when it comes back, as before, and a disposed host is not drawn to (#1024).
