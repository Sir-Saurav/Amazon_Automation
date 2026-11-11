# Implementation Plan

## Tasks

## Overview

This task list implements the fix for video playback issues in the Amazon Automation video rendering pipeline. The fix introduces a `VideoPreBufferManager` class that manages the complete lifecycle of video elements from pre-buffering through cleanup, ensuring frames are decoded and ready before playback starts.

**Bug Condition (C)**: Video elements are loaded at playback time without pre-buffering, or background video transitions occur without adequate pre-warming (less than 3 seconds, readyState < 3), or GPU decoder resources are not properly released.

**Expected Behavior**: Smooth video playback with no frame drops, seamless transitions, and proper GPU resource management.

**Preservation**: All existing image-based slideshow, Ken Burns animation, audio sync, QR code overlay, and direct stream functionality must remain unchanged.

---

- [ ] 1. Write bug condition exploration tests
  - **Property 1: Bug Condition** - Video Playback Stuttering
  - **CRITICAL**: These tests MUST FAIL on unfixed code - failure confirms the bug exists
  - **DO NOT attempt to fix the tests or the code when they fail**
  - **NOTE**: These tests encode the expected behavior - they will validate the fix when they pass after implementation
  - **GOAL**: Surface counterexamples that demonstrate the bug exists
  - **Scoped PBT Approach**: For deterministic bugs, scope the property to concrete failing case(s) to ensure reproducibility

  - [x] 1.1 Intro video start latency test
    - Measure time from `playVideo()` call to first frame rendered for intro videos
    - Test that intro video first frame latency exceeds 500ms on unfixed code
    - Use performance.now() to measure timing
    - Run test on UNFIXED code
    - **EXPECTED OUTCOME**: Test FAILS (latency > 100ms threshold) - confirms lazy loading bug
    - Document counterexample: "intro video takes X ms to start playback, expected < 100ms"
    - _Bug_Condition: isBugCondition(input) where input.phase = 'intro' AND input.videoElement.createdAt >= input.playbackStartTime_
    - _Requirements: 2.1, 2.2, 2.3_

  - [~] 1.2 Background video transition stutter test
    - Measure frame drops during background video transition at 1.5s pre-warm timing
    - Test that transition produces black frames or stutter when pre-warm < 3s
    - Simulate slideshow with multiple background video clips
    - Run test on UNFIXED code
    - **EXPECTED OUTCOME**: Test FAILS (stutter detected) - confirms insufficient pre-warm timing
    - Document counterexample: "background transition at index N shows X dropped frames"
    - _Bug_Condition: isBugCondition(input) where input.phase = 'slideshow' AND input.preWarmTime < 3.0_
    - _Requirements: 2.5_

  - [~] 1.3 GPU resource exhaustion test
    - Run 5 consecutive video renders with intro/outro videos
    - Measure GPU memory and decoder resource usage after each render
    - Test that performance degrades across consecutive renders on unfixed code
    - Run test on UNFIXED code
    - **EXPECTED OUTCOME**: Test FAILS (memory not released, performance degrades)
    - Document counterexample: "render N shows X% performance degradation"
    - _Bug_Condition: isBugCondition(input) where input.phase = 'cleanup' AND input.videoElement.decoderReleased = false_
    - _Requirements: 2.6_

  - [~] 1.4 Outro video gap test
    - Measure gap between slideshow end and outro video start
    - Test that outro video shows > 100ms gap on unfixed code
    - Use MediaRecorder output to detect recording gaps
    - Run test on UNFIXED code
    - **EXPECTED OUTCOME**: Test FAILS (gap > 50ms threshold) - confirms no pre-buffering
    - Document counterexample: "outro gap is X ms, expected < 50ms"
    - _Bug_Condition: isBugCondition(input) where input.phase = 'outro' AND input.videoElement.createdAt >= input.playbackStartTime_
    - _Requirements: 2.1, 2.2, 2.4_

- [ ] 2. Write preservation property tests (BEFORE implementing fix)
  - **Property 2: Preservation** - Non-Video Functionality
  - **IMPORTANT**: Follow observation-first methodology
  - Observe behavior on UNFIXED code for non-buggy inputs (image-only renders)
  - Write property-based tests capturing observed behavior patterns
  - Property-based testing generates many test cases for stronger guarantees
  - Run tests on UNFIXED code
  - **EXPECTED OUTCOME**: Tests PASS (this confirms baseline behavior to preserve)

  - [~] 2.1 Image-only slideshow preservation test
    - Render video with no intro/outro/background videos (image-based slideshow only)
    - Observe and record: output duration, frame count, Ken Burns animation behavior
    - Write property-based test: for all image-only inputs, output matches observed behavior
    - Verify test passes on UNFIXED code
    - **EXPECTED OUTCOME**: Test PASSES (confirms image slideshow baseline)
    - _Requirements: 3.1, 3.2_

  - [~] 2.2 Audio synchronization preservation test
    - Render video with audio track (no intro/outro videos)
    - Observe and record: audio-video sync timing, AudioBuffer usage
    - Write property-based test: audio remains synchronized with video frames
    - Verify test passes on UNFIXED code
    - **EXPECTED OUTCOME**: Test PASSES (confirms audio sync baseline)
    - _Requirements: 3.3_

  - [~] 2.3 Ken Burns animation preservation test
    - Render video with Ken Burns effect (no intro/outro videos)
    - Observe and record: zoom/pan timing, animation parameters
    - Write property-based test: Ken Burns animation behavior unchanged
    - Verify test passes on UNFIXED code
    - **EXPECTED OUTCOME**: Test PASSES (confirms Ken Burns baseline)
    - _Requirements: 3.2_

  - [~] 2.4 QR code and overlay preservation test
    - Render video with QR code overlay (no intro/outro videos)
    - Observe and record: QR code timing, position, visibility
    - Write property-based test: QR code appears at correct time and position
    - Verify test passes on UNFIXED code
    - **EXPECTED OUTCOME**: Test PASSES (confirms overlay baseline)
    - _Requirements: 3.5_

  - [~] 2.5 Portrait format preservation test
    - Render portrait format video (59.5s max, playback rate adjustment)
    - Observe and record: duration constraint, playback rate changes
    - Write property-based test: portrait format constraints maintained
    - Verify test passes on UNFIXED code
    - **EXPECTED OUTCOME**: Test PASSES (confirms portrait format baseline)
    - _Requirements: 3.8_

  - [~] 2.6 Direct stream preservation test
    - Render video with directStream/OPFS enabled (if available)
    - Observe and record: chunk streaming behavior, memory usage
    - Write property-based test: direct stream functionality unchanged
    - Verify test passes on UNFIXED code
    - **EXPECTED OUTCOME**: Test PASSES (confirms streaming baseline)
    - _Requirements: 3.7_

- [x] 3. Create VideoPreBufferManager module
  - Create new file: `src/utils/videoPreBufferManager.ts`

  - [x] 3.1 Implement VideoPreBufferManager class structure
    - Create class with private Maps for pre-buffered videos and background queue
    - Define interfaces: PreBufferedVideo, PreBufferOptions
    - Export class and interfaces
    - _Bug_Condition: N/A (infrastructure)_
    - _Expected_Behavior: N/A (infrastructure)_
    - _Preservation: N/A (new module, no existing behavior to preserve)_
    - _Requirements: 2.1, 2.2_

  - [x] 3.2 Implement preBufferVideo method
    - Accept source (File|Blob|string), id, and options
    - Create video element with preload="auto" and hardware acceleration hints
    - Load video and wait for readyState >= 3 (HAVE_FUTURE_DATA)
    - Decode at least one frame before returning
    - Store in preBufferedVideos Map with metadata
    - Handle timeout (default 30s) with fallback
    - _Bug_Condition: isBugCondition(input) where videoElement.createdAt >= playbackStartTime_
    - _Expected_Behavior: Return video element with readyState >= 3 and frameDecoded=true_
    - _Preservation: N/A (new functionality)_
    - _Requirements: 2.2_

  - [x] 3.3 Implement waitForReadyState helper method
    - Poll video.readyState until >= minState (default 3)
    - Use requestVideoFrameCallback for frame decode verification when available
    - Fall back to setTimeout polling when rvf not available
    - Return boolean success/failure
    - _Bug_Condition: N/A (helper method)_
    - _Expected_Behavior: Return true when readyState >= minState within timeout_
    - _Preservation: N/A (helper method)_
    - _Requirements: 2.2_

  - [x] 3.4 Implement preBufferBackgroundVideos method
    - Accept array of video sources and total duration
    - Pre-create video elements for all background clips
    - Pre-buffer first clip fully (readyState >= 3)
    - Queue remaining clips for sequential pre-warming
    - Return array of pre-created elements
    - _Bug_Condition: isBugCondition(input) where input.phase = 'slideshow' AND input.nextVideo.readyState < 3_
    - _Expected_Behavior: First video ready, remaining queued for pre-warming_
    - _Preservation: N/A (new functionality)_
    - _Requirements: 2.4_

  - [x] 3.5 Implement warmNextBackgroundVideo method
    - Accept current index and time remaining
    - Pre-warm next video clip at least 3 seconds before transition
    - Wait for readyState >= 3 before marking as ready
    - Return boolean indicating readiness
    - _Bug_Condition: isBugCondition(input) where input.preWarmTime < 3.0_
    - _Expected_Behavior: Return true when next video readyState >= 3_
    - _Preservation: N/A (new functionality)_
    - _Requirements: 2.5_

  - [x] 3.6 Implement releaseVideo and releaseAll methods
    - Execute complete cleanup sequence: pause → currentTime=0 → load() → remove() → revoke URL
    - Remove from preBufferedVideos Map
    - Handle blob URL revocation
    - Clear video src attribute
    - _Bug_Condition: isBugCondition(input) where input.videoElement.decoderReleased = false_
    - _Expected_Behavior: GPU decoder resources fully released, no memory leaks_
    - _Preservation: N/A (cleanup functionality)_
    - _Requirements: 2.6_

  - [x] 3.7 Implement cleanupVideoElement private helper
    - Step 1: video.pause()
    - Step 2: video.currentTime = 0
    - Step 3: video.load() (releases GPU decoder)
    - Step 4: video.remove() (remove from DOM)
    - Step 5: URL.revokeObjectURL(src) if blob URL
    - Step 6: video.removeAttribute('src')
    - _Bug_Condition: isBugCondition(input) where input.phase = 'cleanup'_
    - _Expected_Behavior: Complete cleanup sequence executed_
    - _Preservation: N/A (helper method)_
    - _Requirements: 2.6_

  - [x] 3.8 Add error handling and timeouts
    - Handle video load errors gracefully
    - Add timeout handling for pre-buffer operations
    - Emit warnings when pre-buffer fails (fall back to lazy load)
    - Ensure cleanup happens in all error paths
    - _Bug_Condition: N/A (error handling)_
    - _Expected_Behavior: Graceful degradation when pre-buffer fails_
    - _Preservation: Existing behavior maintained when pre-buffer unavailable_
    - _Requirements: 2.1, 2.2_

- [x] 4. Modify videoUtils.ts renderVideoBlob function
  - Update `src/utils/videoUtils.ts`

  - [x] 4.1 Import and initialize VideoPreBufferManager
    - Import VideoPreBufferManager from new module
    - Create manager instance at start of renderVideoBlob
    - Store manager in function scope for all phases
    - _Bug_Condition: N/A (integration)_
    - _Expected_Behavior: Manager available for all video operations_
    - _Preservation: N/A (initialization)_
    - _Requirements: 2.1_

  - [x] 4.2 Pre-buffer intro video before recording starts
    - Before MediaRecorder starts, call manager.preBufferVideo(introVideo, 'intro')
    - Wait for readyState >= 3 before proceeding
    - Store pre-buffered element for playVideo use
    - Skip if no intro video provided (Requirement 3.1)
    - _Bug_Condition: isBugCondition(input) where input.phase = 'intro' AND videoElement.createdAt >= playbackStartTime_
    - _Expected_Behavior: Intro video ready before recording starts_
    - _Preservation: Continue to skip intro phase when not provided (Requirement 3.1)_
    - _Requirements: 2.1, 2.2, 2.3_

  - [x] 4.3 Pre-buffer outro video before recording starts
    - Before MediaRecorder starts, call manager.preBufferVideo(outroVideo, 'outro')
    - Wait for readyState >= 3 before proceeding
    - Store pre-buffered element for playVideo use
    - Skip if no outro video provided
    - _Bug_Condition: isBugCondition(input) where input.phase = 'outro' AND videoElement.createdAt >= playbackStartTime_
    - _Expected_Behavior: Outro video ready before recording starts_
    - _Preservation: Continue to skip outro phase when not provided_
    - _Requirements: 2.1, 2.2, 2.4_

  - [x] 4.4 Pre-warm first background video
    - After intro pre-buffering, pre-warm first background video
    - Call manager.preBufferBackgroundVideos() for background clips
    - Ensure readyState >= 3 before intro playback completes
    - Pass pre-buffered element to slideshow phase
    - _Bug_Condition: isBugCondition(input) where input.phase = 'slideshow' AND input.nextVideo.readyState < 3_
    - _Expected_Behavior: First background video ready before slideshow starts_
    - _Preservation: Continue to use blurred image backgrounds when videos not provided (Requirement 3.2)_
    - _Requirements: 2.4_

  - [x] 4.5 Update background video transition timing
    - Change pre-warm timing from 1.5s to 3s
    - Update condition: `if (nextVideo && timeRemaining < 3.0`
    - Call manager.warmNextBackgroundVideo() at 3s before transition
    - Add readyState >= 3 verification before crossfade
    - Add fallback: skip crossfade if video not ready
    - _Bug_Condition: isBugCondition(input) where input.preWarmTime < 3.0_
    - _Expected_Behavior: Background transitions start 3s before needed point_
    - _Preservation: Existing crossfade behavior maintained when video is ready_
    - _Requirements: 2.5_

  - [x] 4.6 Replace cleanup with manager.releaseAll()
    - In finally block, replace current cleanup with manager.releaseAll()
    - Ensure cleanup happens in all error paths
    - Handle cleanup for both videoUtils-managed and manager-managed elements
    - _Bug_Condition: isBugCondition(input) where input.phase = 'cleanup' AND videoElement.decoderReleased = false_
    - _Expected_Behavior: All video elements cleaned up with complete sequence_
    - _Preservation: Existing non-video cleanup logic unchanged_
    - _Requirements: 2.6_

- [ ] 5. Modify videoUtils.ts playVideo function
  - Update playVideo to accept pre-buffered elements

  - [x] 5.1 Add optional preBufferedElement parameter
    - Add `preBufferedElement?: HTMLVideoElement` to function signature
    - Maintain backward compatibility with existing callers
    - Document parameter in JSDoc
    - _Bug_Condition: N/A (API change)_
    - _Expected_Behavior: Function accepts pre-buffered elements_
    - _Preservation: Existing callers without pre-buffered element continue to work_
    - _Requirements: 2.3_

  - [x] 5.2 Use pre-buffered element when available
    - If preBufferedElement is provided, skip document.createElement('video')
    - Use pre-buffered element directly
    - Skip src assignment and initial setup (already done in pre-buffer)
    - Start playback immediately
    - _Bug_Condition: isBugCondition(input) where videoElement.createdAt >= playbackStartTime_
    - _Expected_Behavior: Instant playback when pre-buffered element provided_
    - _Preservation: Existing element creation when pre-buffered not provided_
    - _Requirements: 2.3_

  - [x] 5.3 Skip cleanup for manager-owned elements
    - Don't cleanup pre-buffered elements within playVideo
    - Only cleanup elements created within function scope
    - Signal completion to manager for managed elements
    - _Bug_Condition: N/A (lifecycle management)_
    - _Expected_Behavior: Manager handles lifecycle of pre-buffered elements_
    - _Preservation: Existing cleanup for dynamically created elements_
    - _Requirements: 2.6_

- [x] 6. Update shortsRenderer.ts
  - Integrate VideoPreBufferManager for shorts rendering

  - [x] 6.1 Import VideoPreBufferManager
    - Add import for VideoPreBufferManager
    - Create manager instance in render function
    - _Bug_Condition: N/A (integration)_
    - _Expected_Behavior: Manager available for shorts rendering_
    - _Preservation: N/A (new integration)_
    - _Requirements: 2.1_

  - [x] 6.2 Pre-buffer background videos for shorts
    - Call manager.preBufferBackgroundVideos() for short-form clips
    - Ensure smooth transitions in short-form content
    - Apply same 3s pre-warm timing
    - _Bug_Condition: isBugCondition(input) where input.phase = 'slideshow' AND input.preWarmTime < 3.0_
    - _Expected_Behavior: Smooth background video transitions in shorts_
    - _Preservation: Existing shorts rendering logic maintained_
    - _Requirements: 2.5_

  - [x] 6.3 Add cleanup in shortsRenderer finally block
    - Call manager.releaseAll() in cleanup
    - Ensure GPU resources released after each short render
    - _Bug_Condition: isBugCondition(input) where input.phase = 'cleanup'_
    - _Expected_Behavior: GPU resources released after shorts render_
    - _Preservation: Existing shorts cleanup logic maintained_
    - _Requirements: 2.6_

- [ ] 7. Verify bug condition exploration tests now pass
  - **Property 1: Expected Behavior** - Video Playback Stuttering Fixed
  - **IMPORTANT**: Re-run the SAME tests from task 1 - do NOT write new tests
  - The tests from task 1 encode the expected behavior
  - When these tests pass, it confirms the expected behavior is satisfied

  - [~] 7.1 Verify intro video latency test passes
    - **Property 1: Expected Behavior** - Intro Video Instant Playback
    - Re-run intro video start latency test from step 1.1
    - **EXPECTED OUTCOME**: Test PASSES (latency < 100ms) - confirms bug is fixed
    - _Requirements: 2.1, 2.2, 2.3_

  - [~] 7.2 Verify background transition test passes
    - **Property 1: Expected Behavior** - Smooth Background Transitions
    - Re-run background video transition stutter test from step 1.2
    - **EXPECTED OUTCOME**: Test PASSES (no stutter, no black frames) - confirms fix
    - _Requirements: 2.5_

  - [~] 7.3 Verify GPU resource exhaustion test passes
    - **Property 1: Expected Behavior** - GPU Resources Released
    - Re-run GPU resource exhaustion test from step 1.3
    - **EXPECTED OUTCOME**: Test PASSES (consistent performance across renders)
    - _Requirements: 2.6_

  - [~] 7.4 Verify outro gap test passes
    - **Property 1: Expected Behavior** - Instant Outro Playback
    - Re-run outro video gap test from step 1.4
    - **EXPECTED OUTCOME**: Test PASSES (gap < 50ms) - confirms pre-buffering
    - _Requirements: 2.1, 2.2, 2.4_

- [ ] 8. Verify preservation tests still pass
  - **Property 2: Preservation** - Non-Video Functionality
  - **IMPORTANT**: Re-run the SAME tests from task 2 - do NOT write new tests
  - Run preservation property tests from step 2
  - **EXPECTED OUTCOME**: Tests PASS (confirms no regressions)
  - Confirm all tests still pass after fix (no regressions)

  - [~] 8.1 Verify image-only slideshow test passes
    - Re-run image-only slideshow preservation test from step 2.1
    - **EXPECTED OUTCOME**: Test PASSES (output identical to unfixed code)
    - _Requirements: 3.1, 3.2_

  - [~] 8.2 Verify audio sync test passes
    - Re-run audio synchronization preservation test from step 2.2
    - **EXPECTED OUTCOME**: Test PASSES (audio sync unchanged)
    - _Requirements: 3.3_

  - [~] 8.3 Verify Ken Burns test passes
    - Re-run Ken Burns animation preservation test from step 2.3
    - **EXPECTED OUTCOME**: Test PASSES (animation unchanged)
    - _Requirements: 3.2_

  - [~] 8.4 Verify QR code test passes
    - Re-run QR code and overlay preservation test from step 2.4
    - **EXPECTED OUTCOME**: Test PASSES (overlay unchanged)
    - _Requirements: 3.5_

  - [~] 8.5 Verify portrait format test passes
    - Re-run portrait format preservation test from step 2.5
    - **EXPECTED OUTCOME**: Test PASSES (constraints unchanged)
    - _Requirements: 3.8_

  - [~] 8.6 Verify direct stream test passes
    - Re-run direct stream preservation test from step 2.6
    - **EXPECTED OUTCOME**: Test PASSES (streaming unchanged)
    - _Requirements: 3.7_

- [ ] 9. Integration tests
  - Test full render pipeline with real video assets

  - [~] 9.1 Test full render with intro, slideshow, and outro
    - Use actual intro/outro videos from `channel_assets/gadget-verse/`
    - Render complete video with all phases
    - Verify smooth playback throughout
    - Measure and document performance metrics
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5, 2.6_

  - [~] 9.2 Test consecutive renders (5+ renders)
    - Run 5 consecutive video renders with same assets
    - Verify consistent performance (no degradation)
    - Verify GPU memory is released between renders
    - Document performance across iterations
    - _Requirements: 2.6_

  - [~] 9.3 Test render with slow loading conditions
    - Simulate network delays or slow video loading
    - Verify pre-buffer timeout handling works
    - Verify graceful fallback to lazy loading
    - Document behavior under adverse conditions
    - _Requirements: 2.1, 2.2_

  - [~] 9.4 Test render cancellation mid-process
    - Start render and cancel mid-way
    - Verify cleanup executes properly
    - Verify no GPU resources left allocated
    - _Requirements: 2.6_

  - [~] 9.5 Test error recovery
    - Force intro video load failure
    - Verify system continues to slideshow phase
    - Verify cleanup happens properly
    - Document error handling behavior
    - _Requirements: 2.1_

- [x] 10. Checkpoint - Ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise.
  - Verify performance benchmarks meet targets:
    - Intro first frame latency < 100ms
    - Background transition frame drops = 0
    - GPU memory fully released after cleanup
    - Consecutive render performance consistent
    - Outro start gap < 50ms

---

## Task Dependency Graph

```json
{
  "waves": [
    {
      "wave": 1,
      "tasks": [1, 2],
      "description": "Exploration and preservation tests (must run on unfixed code)"
    },
    {
      "wave": 2,
      "tasks": [3],
      "description": "Create VideoPreBufferManager module"
    },
    {
      "wave": 3,
      "tasks": [4, 5, 6],
      "description": "Modify videoUtils.ts and shortsRenderer.ts (parallel)"
    },
    {
      "wave": 4,
      "tasks": [7, 8],
      "description": "Verify tests pass after fix"
    },
    {
      "wave": 5,
      "tasks": [9],
      "description": "Integration tests"
    },
    {
      "wave": 6,
      "tasks": [10],
      "description": "Final checkpoint"
    }
  ]
}
```

```
Task 1 (Exploration Tests)
    ↓
Task 2 (Preservation Tests)
    ↓
Task 3 (VideoPreBufferManager)
    ├──→ Task 4 (videoUtils renderVideoBlob)
    │        └──→ Task 5 (videoUtils playVideo)
    └──→ Task 6 (shortsRenderer)
              ↓
Task 7 (Verify Exploration Tests Pass)
    ↓
Task 8 (Verify Preservation Tests Pass)
    ↓
Task 9 (Integration Tests)
    ↓
Task 10 (Checkpoint)
```

**Dependencies:**
- Tasks 1 and 2 MUST complete before Task 3 (tests must run on unfixed code first)
- Task 3 MUST complete before Tasks 4, 5, and 6 (VideoPreBufferManager is a prerequisite)
- Tasks 4, 5, and 6 can proceed in parallel after Task 3
- Task 7 MUST complete after Tasks 4-6 (verify fix works)
- Task 8 MUST complete after Task 7 (verify no regressions)
- Task 9 MUST complete after Tasks 7-8 (integration validation)
- Task 10 is the final checkpoint

---

## Notes

### Testing Approach
This task list follows the bug condition methodology:
1. **Explore**: Write tests BEFORE fix to understand the bug (Task 1)
2. **Preserve**: Write tests for non-buggy behavior (Task 2)
3. **Implement**: Apply the fix with understanding (Tasks 3-6)
4. **Validate**: Verify fix works and doesn't break anything (Tasks 7-10)

### Key Files
- `src/utils/videoPreBufferManager.ts` - New module (Task 3)
- `src/utils/videoUtils.ts` - Modified (Tasks 4-5)
- `src/utils/shortsRenderer.ts` - Modified (Task 6)

### Performance Targets
| Metric | Before Fix | After Fix Target |
|--------|-----------|------------------|
| Intro first frame latency | 500-2000ms | <100ms |
| Background transition frame drops | 1-5 frames | 0 frames |
| GPU memory after cleanup | Not released | Fully released |
| Consecutive render performance | Degrades | Consistent |
| Outro start gap | 300-1500ms | <50ms |
