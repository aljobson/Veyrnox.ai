# Veyrnox motion templates

Open **Templates → Veyrnox motion templates → Browse all** or use the same collection on Home. The catalogue includes 127 editable projects across 13 collections. Each has a shot direction, format, title and three starting scenes. Search by subject or effect. A collection can be shared with `/app/templates?collection=launch#motion-templates`.

## Creating a film

- Select a card to edit it. Play and pause are separate from opening the editor. The shared preview player handles reduced motion, data saving and viewport limits.
- Bookmark a template to find it again on this browser. Use **Copy template link** to share the original starter without personal edits, prompts or media.
- Toggle the template reel in empty scenes or attach a photo or muted clip. Import from the device or Library. A photo set fills available slots, then adds scenes up to eight. A failed import leaves the previous timeline in place.
- Edit the brand name, colour, headlines, captions and scene order. Projects-enabled workspaces can copy Brand Kit values. Choose 2, 3, 4, 5, 6, 8 or 10 seconds per scene. The template reel spans the timeline and loops on long edits. Personal and generated clips start at their own beginning and loop or trim to fit.
- Export a silent MP4 or WebM in real time while keeping the tab visible. The scene pack has stills at 720 × 1280, 1080 × 1080 and 1280 × 720, a project, shot descriptions and timed titles in SRT format. Local exports spend no credits.
- Save a project to reopen its layout and text. Imported media and job credentials are excluded. Personal media must be reattached. Only known catalogue IDs can select template footage.

## AI workflows

**AI workflows** opens guided skills and the live Tools directory. Existing route flags, account checks and availability apply. **Create AI shots** opens the project-specific controls.

1. Write a shared subject and art direction, then edit the action of each scene. An empty subject uses the original Veyrnox concept.
2. Choose image or video. For reference-based generation select a Library image. Private device files are never automatically uploaded. Some reference models inherit the source proportions.
3. Review one shot in Create, send a reviewed brief of up to 500 characters to Video Agent for a separate plan and price, or review the whole sequence in the template. Save the local project before switching pages.
4. Review all prompts, the compatible model, duration and maximum credits. Each generated scene is an independent job. Identity and motion can vary between shots. A reference requires rights confirmation. Jobs start in order and the next one waits for the previous result. Changing prices cannot authorize a higher debit.
5. Preview successful shots, plan a separately priced retake or apply all results to the timeline. Completed stills can also become the inputs to a new image-to-video sequence after a second review. A full-length source remains in Library.
6. Closing stops future submissions. Outstanding jobs can still finish and be charged. **Resume multi-shot** restores the most recent list in that tab for the signed-in account. Checking status only reads existing jobs. A lost submission response can be retried with its original key. There is no background spending on reload. The resume slot excludes signed URLs and payment authorization.

## Production media

The source directions are in [motionConcepts.mjs](../../app/veyrnox/_lib/motionConcepts.mjs). [The preparation script](../../scripts/prepare-motion-previews.mjs) writes a private manifest with the `briefs` action. The [production queue](../../scripts/motion-footage.py) uses the official authenticated Veyrnox CLI client, requires explicit submission and a separate private ledger folder, and reserves each job before sending it. Preserve that ledger for every restart of the same production run. A new folder would reset the ledger. The 3,500-credit ceiling and 23-credit unit price apply to this production batch only. Future work needs its own budget.

After checking the originals, the `approve` action takes explicit template IDs, crops square outputs centrally, removes audio and metadata, creates H.264 web copies and JPEG posters, and rebuilds [the media manifest](../../app/veyrnox/_lib/motionMedia.mjs). Keep raw clips, OAuth files and job records outside public assets. A missing or unapproved video uses the motion-graphics treatment.

## Release checks and limits

The browser stores one resumable shot list per account per tab. Export a project to move it between devices. Specialist tools open their existing Veyrnox workflows.

- **Storefronts** accept public HTTPS product links on a single myshopify.com subdomain. Redirects are rejected. For other stores, import a CSV, JSON or saved HTML file with structured product data. Select a variant before applying its details. Photography is supplied separately. Workspaces with Publish can also choose a saved product.
- **Garment transfer** uses two ordered image references, the person first and the garment second. Review the selected model, permissions and credit estimate before generating looks. Generated previews illustrate styling and cannot guarantee physical fit.
- **Transcript** accepts text, SRT or WebVTT. Edit, split, merge and time captions, burn them into the video or download the subtitle file. This edits the caption track only. It does not transcribe or cut audio.
- **Publish** opens the existing composer for a generated video or an eligible MP4 export after upload and rights confirmation. Account permissions and upload limits apply. Select destinations and review the post there. Exporting alone never posts a video.
