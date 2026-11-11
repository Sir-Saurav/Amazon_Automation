# Bugfix Requirements Document

## Introduction

This document addresses video playback issues in the Amazon Automation video rendering pipeline that cause lag, stuttering, and playback problems during video generation. The system uses a browser-based MediaRecorder to composite intro/outro clips and background videos in real-time. The issues stem from missing pre-buffering mechanisms, improper video decoder resource management, and race conditions between video element lifecycle and MediaRecorder timing.

## Bug Analysis

### Current Behavior (Defect)

1.1 WHEN the `playVideo` function is called for intro/outro videos THEN the system creates a new video element dynamically and starts loading the video only at that moment, causing playback delays and stuttering.

1.2 WHEN the video element is created inside `playVideo` THEN the system sets `video.src` and immediately attempts to play without waiting for adequate buffer, leading to frame drops and lag.

1.3 WHEN the `playVideo` function sets up the video element THEN the system does not pre-warm the video decoder by forcing at least one frame decode before playback starts.

1.4 WHEN the intro video playback ends and transitions to slideshow phase THEN the system has not pre-buffered the first background video, causing a visible gap or stutter.

1.5 WHEN background videos transition between clips during slideshow phase THEN the system attempts to play the next video with only 1.5 seconds notice and no guarantee of decoded frames, causing transition stuttering.

1.6 WHEN video elements are cleaned up in the finally block THEN the system may not properly release GPU decoder resources because video elements are paused but not explicitly reset before removal.

1.7 WHEN the MediaRecorder starts recording THEN the system has not pre-allocated video decoder resources for upcoming intro/outro videos, causing the first frames to be dropped or corrupted.

### Expected Behavior (Correct)

2.1 WHEN the `renderVideoBlob` function begins THEN the system SHALL pre-buffer intro and outro video elements before any recording starts, ensuring frames are decoded and ready.

2.2 WHEN pre-buffering intro/outro videos THEN the system SHALL load the video into a pre-created video element, wait for `readyState >= 3` (HAVE_FUTURE_DATA), and decode at least one frame before the recording phase begins.

2.3 WHEN intro video playback is about to start THEN the system SHALL use the pre-buffered video element that already has decoded frames, eliminating load-time lag.

2.4 WHEN the intro video phase ends THEN the system SHALL have already pre-warmed the first background video element to ensure seamless transition.

2.5 WHEN background videos need to transition during slideshow THEN the system SHALL pre-buffer the next video clip at least 3 seconds before the transition point and verify `readyState >= 3` before initiating crossfade.

2.6 WHEN cleaning up video elements THEN the system SHALL explicitly pause, reset `currentTime`, call `load()` to release decoder resources, then remove the element from DOM and revoke blob URLs.

2.7 WHEN the recording pipeline initializes THEN the system SHALL allocate video decoder resources upfront by pre-creating video elements for all phases (intro, background videos, outro) with `preload="auto"` and hardware acceleration hints.

### Unchanged Behavior (Regression Prevention)

3.1 WHEN no intro/outro video is provided THEN the system SHALL CONTINUE TO skip the intro/outro phases and proceed directly to slideshow recording.

3.2 WHEN background videos are not provided THEN the system SHALL CONTINUE TO use blurred image backgrounds with the existing Ken Burns animation logic.

3.3 WHEN audio is pre-decoded separately from video THEN the system SHALL CONTINUE TO use the pre-decoded AudioBuffer for synchronized audio playback with the video.

3.4 WHEN `requestVideoFrameCallback` is available THEN the system SHALL CONTINUE TO use it for frame-accurate video rendering instead of the Worker-based ticker.

3.5 WHEN the video is not fullscreen (letterboxed) THEN the system SHALL CONTINUE TO apply the fast blur background effect using the secondary blur canvas.

3.6 WHEN video duration differs from audio duration THEN the system SHALL CONTINUE TO use the longer duration and draw the last video frame while audio finishes.

3.7 WHEN `directStream` or OPFS is available THEN the system SHALL CONTINUE TO stream video chunks directly to disk instead of accumulating in RAM.

3.8 WHEN portrait format is selected THEN the system SHALL CONTINUE TO apply the 59.5 second maximum time constraint with audio playback rate adjustment.
