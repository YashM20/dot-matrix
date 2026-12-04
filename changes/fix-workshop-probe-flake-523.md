visitor: none
engineering: The workshop probe stops flaking: it counts kintsugi breaks instead of reading the world mode after a swipe, polls for the tap, and fails a stalled step by name in 20 s; a lifted tap stays pressed until it commits; a kintsugi tap after a hover keeps the breaks struck since; probe dispatches take a repeat count and each finishes (#523, #529).
