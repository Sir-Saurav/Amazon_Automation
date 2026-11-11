# Video Playback Issues Bugfix Design

## Overview

This design document addresses video playback issues in the Amazon Automation video rendering pipeline that cause lag, stuttering, and playback problems during video generation. The system uses a browser-based MediaRecorder to composite intro/outro clips and background videos in real-time.

The root causes identified are:
1. **Lazy video loading**: Video elements are created dynamically at playback time instead of being pre-buffered
2. **Insufficient pre-warm timing**: Background videos get only 1.5s notice before transition (Requirement 2.5 specifies 3s)
3. **Incomplete cleanup**: Video elements are paused but not properly reset before removal, leaving GPU decoder resources occupied
4. **No decoder pre-allocation**: No upfront resource allocation for the video decoder pipeline

The fix introduces a `VideoPreBufferManager` class that manages the complete lifecycle of video elements from pre-buffering through cleanup, ensuring frames are decoded and ready before playback starts.

## Glossary

- **Bug_Condition (C)**: The condition that triggers video playback stuttering - when video elements are loaded at playback time without pre-buffering, or when background video transitions occur without adequate pre-warming
- **Property (P)**: The desired behavior - smooth video playback with no frame drops, seamless transitions, and proper GPU resource management
- **Preservation**: Existing image-based slideshow, Ken Burns animation, audio sync, QR code overlay, and direct stream functionality must remain unchanged
- **readyState**: HTMLVideoElement property indicating buffer state (0=HAVE_NOTHING, 1=HAVE_METADATA, 2=HAVE_CURRENT_DATA, 3=HAVE_FUTURE_DATA, 4=HAVE_ENOUGH_DATA)
- **VideoPreBufferManager**: New class that manages video element lifecycle from pre-buffering through cleanup
- **GPU Decoder Resource**: Hardware-accelerated video decoder that must be explicitly released to avoid resource contention
- **Pre-warm**: The act of loading and decoding video frames before they are needed for playback

## Bug Details

### Bug Condition

The bug manifests when the `renderVideoBlob` function attempts to play intro/outro videos or transition between background video clips. The `playVideo` function creates video elements dynamically at call time without pre-buffering, and background video transitions only pre-warm 1.5 seconds before the transition point.

**Formal Specification:**
```
FUNCTION isBugCondition(input)
  INPUT: input of type VideoPlaybackContext
  OUTPUT: boolean
  
  // Case 1: Intro/Outro playback without pre-buffering
  IF input.phase IN ['intro', 'outro'] AND input.videoElement.createdAt >= input.playbackStartTime THEN
    RETURN true
  END IF
  
  // Case 2: Background video transition with insufficient pre-warm
  IF input.phase = 'slideshow' AND input.backgroundTransition THEN
    IF input.preWarmTime < 3.0 THEN
      RETURN true
    END IF
    IF input.nextVideo.readyState < 3 THEN
      RETURN true
    END IF
  END IF
  
  // Case 3: Video element cleanup without proper resource release
  IF input.phase = 'cleanup' AND input.videoElement.decoderReleased = false THEN
    RETURN true
  END IF
  
  RETURN false
END FUNCTION
```

### Examples

- **Intro video stutter**: User provides intro video, `playVideo` creates element and attempts immediate playback. Video lags for 500-2000ms while browser decodes first frames.
  - Expected: Instant playback with frame already decoded
  - Actual: Visible stutter/lag at start of intro

- **Background transition stutter**: During slideshow, background clip changes from clip[0] to clip[1]. Next video is pre-warmed only 1.5s before transition with no readyState verification.
  - Expected: Seamless crossfade at 0.65s transition point
  - Actual: Black frame or stutter during crossfade

- **GPU decoder exhaustion**: After rendering multiple videos in sequence, GPU decoder resources are not released properly. Subsequent renders show degraded performance or fail.
  - Expected: Consistent performance across multiple renders
  - Actual: Progressive degradation or failure after 3-5 renders

- **Outro video delay**: After slideshow ends, outro video is loaded fresh causing gap in recording.
  - Expected: Immediate outro playback with pre-buffered element
  - Actual: 500-1500ms gap or stutter

## Expected Behavior

### Preservation Requirements

**Unchanged Behaviors:**
- Image-based slideshow with Ken Burns animation must continue working exactly as before (Requirements 3.2)
- Audio synchronization via pre-decoded AudioBuffer must remain unchanged (Requirement 3.3)
- `requestVideoFrameCallback` usage for frame-accurate rendering when available (Requirement 3.4)
- Fast blur background effect for letterboxed videos (Requirement 3.5)
- Duration handling when video and audio durations differ (Requirement 3.6)
- Direct stream / OPFS functionality for RAM-efficient recording (Requirement 3.7)
- Portrait format 59.5s time constraint with playback rate adjustment (Requirement 3.8)
- Skip intro/outro phases when not provided (Requirement 3.1)

**Scope:**
All inputs that do NOT involve video playback (intro/outro/background videos) should be completely unaffected by this fix. This includes:
- Image-only slideshow renders (no background videos)
- Audio processing and synchronization
- QR code and overlay rendering
- Canvas composition and effects

## Hypothesized Root Cause

Based on the bug description and code analysis, the most likely issues are:

1. **Lazy Video Element Creation**: The `playVideo` function (line ~1846) creates video elements inside the function call rather than accepting pre-buffered elements
   - `document.createElement('video')` is called at playback time
   - No mechanism exists to pass in pre-buffered video elements
   - The function signature doesn't support pre-buffered elements

2. **Insufficient Pre-warm Timing**: Background video transition logic (line ~2258) uses 1.5s pre-warm window instead of required 3s
   - Code: `if (nextVideo && timeRemaining < 1.5 && (nextVideo.paused || nextVideo.ended))`
   - This doesn't meet Requirement 2.5's 3-second specification
   - No readyState verification before initiating crossfade

3. **Incomplete Cleanup Sequence**: Video element cleanup in finally block (line ~2480) pauses but doesn't reset properly
   - Code calls `v.pause()` but doesn't reset `currentTime` before `load()`
   - Blob URLs may not be revoked in all error paths
   - GPU decoder resources may remain allocated

4. **No Decoder Pre-allocation**: Background video elements (line ~1450) are created with proper settings but intro/outro are not
   - Intro/outro have no pre-allocation mechanism
   - No hardware acceleration hints are set on intro/outro video elements

## Correctness Properties

Property 1: Bug Condition - Pre-buffered Video Playback

_For any_ video playback phase (intro, outro, or background transition) where the video element has been pre-buffered with `readyState >= 3` and at least one frame decoded, the fixed function SHALL start playback immediately without frame drops, lag, or stuttering, completing the playback within the expected duration.

**Validates: Requirements 2.1, 2.2, 2.3, 2.4**

Property 2: Bug Condition - Background Video Transition

_For any_ background video transition where the next video clip is pre-warmed at least 3 seconds before the transition point with `readyState >= 3`, the fixed function SHALL execute a seamless crossfade without black frames, stuttering, or visible gaps.

**Validates: Requirements 2.5**

Property 3: Bug Condition - GPU Resource Cleanup

_For any_ video element cleanup operation, the fixed function SHALL release GPU decoder resources by executing the complete cleanup sequence: pause, reset currentTime, call load(), remove from DOM, and revoke blob URLs.

**Validates: Requirements 2.6**

Property 4: Preservation - Non-Video Functionality

_For any_ render that does NOT use video elements (image-only slideshow, no intro/outro), the fixed function SHALL produce exactly the same output as the original function, preserving all existing image rendering, audio synchronization, and overlay functionality.

**Validates: Requirements 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.7, 3.8**

## Fix Implementation

### Changes Required

**New File**: `src/utils/videoPreBufferManager.ts`

**Purpose**: Centralized video element lifecycle management with pre-buffering, hardware acceleration hints, and proper cleanup.

```typescript
/**
 * VideoPreBufferManager
 * Manages pre-buffering and lifecycle of video elements for smooth playback.
 * 
 * Responsibilities:
 * - Pre-create video elements with hardware acceleration hints
 * - Wait for readyState >= 3 (HAVE_FUTURE_DATA)
 * - Decode at least one frame before playback
 * - Manage background video pre-warming with 3s advance notice
 * - Execute complete cleanup sequence for GPU resource release
 */
export class VideoPreBufferManager {
  private preBufferedVideos: Map<string, PreBufferedVideo> = new Map();
  private backgroundVideoQueue: HTMLVideoElement[] = [];
  
  async preBufferVideo(
    source: File | Blob | string,
    id: string,
    options?: PreBufferOptions
  ): Promise<HTMLVideoElement>;
  
  async preBufferBackgroundVideos(
    sources: string[],
    totalDuration: number
  ): Promise<HTMLVideoElement[]>;
  
  async warmNextBackgroundVideo(
    currentIndex: number,
    timeRemaining: number
  ): Promise<boolean>;
  
  releaseVideo(id: string): void;
  
  releaseAll(): void;
  
  private async waitForReadyState(
    video: HTMLVideoElement,
    minState: number,
    timeoutMs: number
  ): Promise<boolean>;
  
  private cleanupVideoElement(video: HTMLVideoElement): void;
}

interface PreBufferedVideo {
  element: HTMLVideoElement;
  blobUrl: string;
  readyState: number;
  frameDecoded: boolean;
}

interface PreBufferOptions {
  preload?: 'none' | 'metadata' | 'auto';
  hardwareAcceleration?: boolean;
  decodeFirstFrame?: boolean;
  timeoutMs?: number;
}
```

**File**: `src/utils/videoUtils.ts`

**Function**: `renderVideoBlob`

**Specific Changes**:

1. **Import and Initialize PreBufferManager**:
   - Import `VideoPreBufferManager` from new module
   - Create manager instance at start of `renderVideoBlob`
   - Use manager for all video element lifecycle operations

2. **Pre-buffer Intro/Outro Videos** (addresses Requirements 2.1, 2.2, 2.3):
   - Before any recording starts, call `manager.preBufferVideo(introVideo, 'intro')`
   - Call `manager.preBufferVideo(outroVideo, 'outro')`
   - Wait for `readyState >= 3` before proceeding
   - Store pre-buffered elements for use in `playVideo`

3. **Pre-warm First Background Video** (addresses Requirement 2.4):
   - After intro pre-buffering, pre-warm first background video element
   - Ensure `readyState >= 3` before intro playback completes
   - Pass pre-buffered element to slideshow phase

4. **Background Video Transition Improvement** (addresses Requirement 2.5):
   - Change pre-warm timing from 1.5s to 3s: `if (nextVideo && timeRemaining < 3.0`
   - Add `readyState >= 3` verification before crossfade initiation
   - Add fallback handling if readyState not met (skip crossfade, continue current)

5. **Cleanup Sequence Enhancement** (addresses Requirement 2.6):
   - Replace current cleanup with `manager.releaseAll()`
   - Ensure complete sequence: pause → currentTime=0 → load() → remove() → revoke URL
   - Handle cleanup in all error paths

**Function**: `playVideo`

**Specific Changes**:

1. **Accept Pre-buffered Video Element**:
   - Add optional `preBufferedElement?: HTMLVideoElement` parameter
   - If provided, skip video element creation and use pre-buffered element
   - Maintain backward compatibility with existing callers

2. **Use Pre-buffered Element When Available**:
   - Check if `preBufferedElement` is provided
   - If so, use it directly without creating new element
   - Skip the `document.createElement('video')` call

3. **Cleanup Integration**:
   - Don't cleanup pre-buffered elements (manager handles lifecycle)
   - Only cleanup elements created within function scope
   - Signal manager when playback completes for managed elements

### Implementation Details

**Pre-buffering Flow**:
```
renderVideoBlob starts
    ↓
Create VideoPreBufferManager
    ↓
Pre-buffer intro video → wait for readyState >= 3
Pre-buffer outro video → wait for readyState >= 3
Pre-buffer first background video → wait for readyState >= 3
    ↓
Start MediaRecorder
    ↓
Play intro (use pre-buffered element)
    ↓
Start slideshow
    ↓
At 3s before transition:
    Pre-warm next background video
    Wait for readyState >= 3
    ↓
At 0.65s before transition:
    Verify readyState >= 3
    Start crossfade
    ↓
Play outro (use pre-buffered element)
    ↓
Stop recording
    ↓
Release all video elements via manager
```

**Cleanup Sequence** (strict order):
```typescript
private cleanupVideoElement(video: HTMLVideoElement): void {
  // 1. Pause playback
  video.pause();
  
  // 2. Reset currentTime to release decoder's position state
  video.currentTime = 0;
  
  // 3. Call load() to explicitly release GPU decoder resources
  video.load();
  
  // 4. Remove from DOM
  video.remove();
  
  // 5. Revoke blob URL (if applicable)
  const src = video.src;
  if (src && src.startsWith('blob:')) {
    URL.revokeObjectURL(src);
  }
  
  // 6. Clear src attribute
  video.removeAttribute('src');
}
```

## Testing Strategy

### Validation Approach

The testing strategy follows a three-phase approach: first, surface counterexamples that demonstrate the bug on unfixed code; second, verify the fix works correctly; third, verify existing behavior is preserved.

### Exploratory Bug Condition Checking

**Goal**: Surface counterexamples that demonstrate the bug BEFORE implementing the fix. Confirm or refute the root cause analysis.

**Test Plan**: Write tests that simulate video playback scenarios and measure timing metrics. Run these tests on the UNFIXED code to observe failures.

**Test Cases**:
1. **Intro Video Start Latency Test**: Measure time from `playVideo()` call to first frame rendered. Expect >500ms latency on unfixed code. (will fail on unfixed code)
2. **Background Transition Test**: Measure frame drops during background video transition at 1.5s pre-warm. Expect visible stutter or black frames. (will fail on unfixed code)
3. **GPU Resource Exhaustion Test**: Run 5 consecutive video renders with intro/outro. Measure performance degradation. Expect progressive slowdown. (will fail on unfixed code)
4. **Outro Gap Test**: Measure gap between slideshow end and outro start. Expect >300ms gap on unfixed code. (will fail on unfixed code)

**Expected Counterexamples**:
- First frame latency >500ms for intro/outro videos
- Black frames or stutter during background video transitions
- GPU memory growth across consecutive renders
- Gaps in recording between phases

### Fix Checking

**Goal**: Verify that for all inputs where the bug condition holds, the fixed function produces the expected behavior.

**Pseudocode:**
```
FOR ALL input WHERE isBugCondition(input) DO
  result := renderVideoBlob_fixed(input)
  ASSERT expectedBehavior(result)
  ASSERT firstFrameLatency < 100ms
  ASSERT noBlackFrames(result)
  ASSERT gpuMemoryReleased(result)
END FOR
```

### Preservation Checking

**Goal**: Verify that for all inputs where the bug condition does NOT hold, the fixed function produces the same result as the original function.

**Pseudocode:**
```
FOR ALL input WHERE NOT isBugCondition(input) DO
  ASSERT renderVideoBlob_original(input) = renderVideoBlob_fixed(input)
END FOR
```

**Testing Approach**: Property-based testing is recommended for preservation checking because:
- It generates many test cases automatically across the input domain
- It catches edge cases that manual unit tests might miss
- It provides strong guarantees that behavior is unchanged for all non-buggy inputs

**Test Plan**: Observe behavior on UNFIXED code first for image-only renders, then write property-based tests capturing that behavior.

**Test Cases**:
1. **Image-Only Slideshow Preservation**: Render with no intro/outro/background videos. Verify output is identical to unfixed code.
2. **Audio Sync Preservation**: Verify audio remains synchronized with video after fix.
3. **Ken Burns Preservation**: Verify Ken Burns animation behavior unchanged.
4. **QR Code Preservation**: Verify QR code appears at correct time and position.
5. **Portrait Format Preservation**: Verify 59.5s constraint and playback rate adjustment unchanged.

### Unit Tests

- Test `VideoPreBufferManager.preBufferVideo()` returns element with readyState >= 3
- Test `VideoPreBufferManager.releaseVideo()` executes complete cleanup sequence
- Test background video pre-warm timing (exactly 3s before transition)
- Test readyState verification before crossfade
- Test error handling when video fails to buffer within timeout

### Property-Based Tests

- Generate random video sources and verify pre-buffering completes within timeout
- Generate random background video counts and verify all transitions are smooth
- Generate random render sequences and verify GPU memory is released after each
- Test that all non-video inputs produce identical output before and after fix

### Integration Tests

- Test full render pipeline with intro, slideshow, and outro
- Test consecutive renders (5+) with same video assets
- Test render with slow network conditions (video loading delays)
- Test render cancellation mid-process (verify cleanup)
- Test error recovery (intro fails to load, should continue to slideshow)

### Performance Benchmarks

| Metric | Before Fix | After Fix Target |
|--------|-----------|------------------|
| Intro first frame latency | 500-2000ms | <100ms |
| Background transition frame drops | 1-5 frames | 0 frames |
| GPU memory after cleanup | Not released | Fully released |
| Consecutive render performance | Degrades | Consistent |
| Outro start gap | 300-1500ms | <50ms |
