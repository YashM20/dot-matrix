visitor: On a slow phone, the kintsugi plate keeps moving right after you tap it instead of pausing as the cracks run out.
engineering: prepareKintsugi() returns nothing while the plate is live after a tap, so the tap's release no longer re-warms loop bakes and stops the card's live frames until they finish (#707).
