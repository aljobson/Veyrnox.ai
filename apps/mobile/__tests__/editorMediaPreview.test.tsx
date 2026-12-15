import { PlaybackPreview } from '../src/components/editor/EditorPlayback';
import { OpeningComparison } from '../src/components/editor/OpeningComparison';
import { webSequenceV3 } from './fixtures/webSequenceV3';
import { act } from 'react';
import { StyleSheet } from 'react-native';
import { createRoot } from 'test-renderer';
import { EditorMediaPreview } from '../src/components/editor/EditorMediaPreview';
import * as editorFrameStore from '../src/components/editor/editorFrameStore';
import { t } from '../src/lib/i18n';
const { createFrameStore } = editorFrameStore;

type Dimensions = { key: string; width: number; height: number };
const mockUpdates: ((previous: Dimensions) => Dimensions)[] = [];
// Hold only the dimension update. React may run it again after the decode effect returns.
jest.mock('react', () => {
    const react = jest.requireActual('react');
    return { ...react, useState(initial: unknown) {
        const state = react.useState(initial);
        return initial && typeof initial === 'object' && 'key' in initial && 'width' in initial && 'height' in initial
            ? [state[0], (update: (previous: Dimensions) => Dimensions) => mockUpdates.push(update)] : state;
    } };
});
const mockDecode = jest.fn();
let mockStatus: (event: { status: string }) => void;
let mockFrame: () => void;
const mockPlayer = { status: 'readyToPlay', currentTime: 0, play: jest.fn(), pause: jest.fn(), generateThumbnailsAsync: mockDecode,
    addListener: jest.fn((name: string, listener: typeof mockStatus) => {
        if (name === 'statusChange') mockStatus = listener;
        return { remove: jest.fn() };
    }) };
const mockQueue: (typeof mockPlayer)[] = [];
const mockFrames = new Map<typeof mockPlayer, () => void>();
jest.mock('expo-video', () => ({ useVideoPlayer: () => jest.requireActual('react').useState(() => mockQueue.shift() ?? mockPlayer)[0],
    VideoView: ({ player, onFirstFrameRender }: { player: typeof mockPlayer; onFirstFrameRender: () => void }) => { mockFrame = onFirstFrameRender; mockFrames.set(player, mockFrame); return null; } }));
let mockLoad: (event: { source: { width: number; height: number } }) => void;
jest.mock('expo-image', () => ({ Image: ({ onLoad }: { onLoad: typeof mockLoad }) => { mockLoad = onLoad; return null; } }));
jest.mock('../src/components/editor/EditorTransformLayer', () => ({
    EditorTransformLayer: ({ children }: { children: React.ReactNode }) => children,
}));

function thumbnail(width = 108, height = 192) {
    const release = jest.fn();
    const read = jest.fn((value: number) => {
        if (release.mock.calls.length) throw new Error('Dimension read after release');
        return value;
    });
    return { get width() { return read(width); }, get height() { return read(height); }, release, read };
}
const empty = { key: '', width: 0, height: 0 };
function preview(id = 'a', kind: 'video' | 'image' = 'video') {
    return <EditorMediaPreview api={{ request: jest.fn() }} localUri={'file:///' + id} media={{ id, kind }}
        clip={{ id, start: 0, len: 30 }} frameStore={createFrameStore()} fps={30} playing={false} />;
}
let root: ReturnType<typeof createRoot>;
beforeEach(() => { mockUpdates.length = 0; mockDecode.mockReset(); root = createRoot(); });
afterEach(async () => { await act(async () => root.unmount()); });

test('decoded orientation survives deferred and repeated dimension updates after release', async () => {
    const first = thumbnail(), extra = thumbnail(192, 108);
    mockDecode.mockResolvedValue([first, extra]);
    await act(async () => root.render(preview()));
    expect(mockDecode).toHaveBeenCalledTimes(1);
    for (const item of [first, extra]) expect(item.release).toHaveBeenCalledTimes(1);
    expect(mockUpdates).toHaveLength(1);
    const next = mockUpdates[0](empty);
    expect(next).toEqual({ key: 'a:video:::file:///a', width: 108, height: 192 });
    expect(mockUpdates[0](next)).toBe(next);
    expect(first.read).toHaveBeenCalledTimes(2);
    expect(extra.read).not.toHaveBeenCalled();
});

test.each(['switch', 'unmount'])('late thumbnails are released without dispatch after %s', async action => {
    const late = thumbnail();
    let done!: (items: typeof late[]) => void;
    mockDecode.mockReturnValueOnce(new Promise(resolve => { done = resolve; })).mockResolvedValue([]);
    await act(async () => root.render(preview()));
    await act(async () => root.render(action === 'switch' ? preview('b') : <></>));
    await act(async () => done([late]));
    expect(late.release).toHaveBeenCalledTimes(1);
    expect(late.read).not.toHaveBeenCalled();
    expect(mockUpdates).toHaveLength(0);
});

test.each([[Infinity, 10], [10, Infinity], [0, 10], [10, -1], [NaN, 10]])('ignores invalid size %p by %p', async (w, h) => {
    const invalid = thumbnail(w, h);
    mockDecode.mockResolvedValue([invalid]);
    await act(async () => root.render(preview()));
    expect(invalid.release).toHaveBeenCalledTimes(1);
    expect(mockUpdates).toHaveLength(0);
});

test.each(['empty', 'rejected'])('keeps native fit on %s decode', async mode => {
    if (mode === 'empty') mockDecode.mockResolvedValue([]);
    else mockDecode.mockRejectedValue(new Error('Unavailable'));
    await act(async () => root.render(preview()));
    expect(mockDecode).toHaveBeenCalledTimes(1);
    expect(mockUpdates).toHaveLength(0);
});

test('still images keep their loaded size', async () => {
    await act(async () => root.render(preview('still', 'image')));
    const source = { width: 120, height: 80 };
    mockLoad({ source });
    source.width = 0;
    expect(mockUpdates[0](empty)).toEqual({ key: 'still:image:::file:///still', width: 120, height: 80 });
    expect(mockDecode).not.toHaveBeenCalled();
});

test.each(['loading', 'readyToPlay'])('comparison rejects a batched error before %s', async status => {
    const ready = jest.fn(), fail = jest.fn();
    await act(async () => root.render(<EditorMediaPreview {...preview().props} onPreviewReady={ready} onPreviewError={fail} />));
    await act(async () => mockFrame());
    expect(ready).toHaveBeenLastCalledWith(true);
    const emit = mockStatus;
    await act(async () => {
        emit({ status: 'error' });
        expect(fail).toHaveBeenCalledTimes(1);
        emit({ status });
        emit({ status: 'readyToPlay' });
    });
    expect(ready).toHaveBeenLastCalledWith(false);
    await act(async () => root.render(preview('other')));
    await act(async () => emit({ status: 'error' }));
    expect(fail).toHaveBeenCalledTimes(1);
});

test('comparison seeks a warm cut without a second load, but waits on a new source', async () => {
    const ready = jest.fn(), store = createFrameStore(), timeline = webSequenceV3();
    const clip = {...timeline.video[0], fadeIn:0};
    timeline.media.n = { ...timeline.media.m, id: 'n' };
    timeline.video = [clip, { ...clip, id: 'join', start: 90, in: 192 },
        { ...clip, id: 'next', start: 180, mediaId: 'n' }];
    mockDecode.mockResolvedValue([]);
    await act(async () => root.render(<PlaybackPreview api={{ request: jest.fn() }} timeline={timeline}
        localMediaUris={{ m: 'file:///m', n: 'file:///n' }} frameStore={store} playing onPreviewReady={ready} />));
    await act(async () => mockFrame());
    expect(ready).toHaveBeenLastCalledWith(true);
    ready.mockClear();
    mockPlayer.currentTime = 190 / timeline.fps;
    await act(async () => store.set(90));
    expect(mockPlayer.currentTime).toBeCloseTo(192 / timeline.fps);
    expect(mockDecode).toHaveBeenCalledTimes(1);
    expect(ready).toHaveBeenLastCalledWith(false);
    await act(async () => store.set(180));
    expect(mockDecode).toHaveBeenCalledTimes(2);
    expect(ready).toHaveBeenLastCalledWith(false);
    await act(async () => mockFrame());
    expect(ready).toHaveBeenLastCalledWith(true);
});

test.each(['land', 'error', 'unmount', 'timeout'])('one comparison seek waits for forward progress: %s', async mode => {
    jest.useFakeTimers();
    let time = 0;
    const writes: number[] = [];
    Object.defineProperty(mockPlayer, 'currentTime', { configurable:true, get: () => time, set: value => writes.push(value) });
    try {
        const store = createFrameStore(), ready = jest.fn(), fail = jest.fn(), timeline = webSequenceV3();
        const clip = {...timeline.video[0], fadeIn:0};
        timeline.video = [clip, { ...clip, id: 'join', start: 90, in: 94 }];
        await act(async () => root.render(<PlaybackPreview api={{ request: jest.fn() }} timeline={timeline}
            localMediaUris={{ m: 'file:///m' }} frameStore={store} playing onPreviewReady={ready} onPreviewError={fail} />));
        await act(async () => mockFrame());
        time = 90 / timeline.fps;
        writes.length = 0;
        await act(async () => store.set(90));
        expect(ready).toHaveBeenLastCalledWith(false);
        await act(async () => jest.advanceTimersByTimeAsync(600));
        time = 94 / timeline.fps;
        await act(async () => { mockStatus({status:'readyToPlay'}); await jest.advanceTimersByTimeAsync(600); });
        expect(ready).toHaveBeenLastCalledWith(false);
        expect(writes).toEqual([time]);
        if (mode === 'error') await act(async () => { mockStatus({status:'error'}); mockStatus({status:'readyToPlay'}); });
        if (mode === 'unmount') await act(async () => root.render(<></>));
        if (mode === 'timeout') await act(async () => jest.advanceTimersByTimeAsync(5000));
        time += .025;
        await act(async () => jest.advanceTimersByTimeAsync(100));
        expect(ready).toHaveBeenLastCalledWith(mode === 'land');
        expect(fail).toHaveBeenCalledTimes(mode === 'error' || mode === 'timeout' ? 1 : 0);
        expect(writes).toHaveLength(1);
    } finally {
        Object.defineProperty(mockPlayer,'currentTime',{configurable:true,writable:true,value:0});
        jest.useRealTimers();
    }
});

test.each(['timeout','read','status','pause throws','crossing','late','tiny'])('comparison owns the active seek and stops on %s', async mode=>{
    jest.useFakeTimers();
    let time=0, broken=false, running=false;
    const writes:number[]=[];
    Object.defineProperty(mockPlayer,'currentTime',{configurable:true,get:()=>{if(broken) throw Error();return time;},set:v=>writes.push(v)});
    mockPlayer.play.mockImplementation(()=>{running=true;});
    mockPlayer.pause.mockImplementation(()=>{running=false;});
    try {
        const ready=jest.fn(), fail=jest.fn(), store=createFrameStore(), timeline=webSequenceV3();
        const clip={...timeline.video[0],fadeIn:0}, start=60, target=61/timeline.fps;
        timeline.video=[{...clip,len:start},{...clip,id:'new',start,in:61,len:mode==='tiny'?2:90}];
        await act(async()=>root.render(<PlaybackPreview api={{request:jest.fn()}} timeline={timeline} localMediaUris={{m:'file:///m'}}
            frameStore={store} playing onPreviewReady={ready} onPreviewError={fail}/>));
        await layoutCanvas();
        await act(async()=>mockFrame());
        time=60/timeline.fps; writes.length=0; ready.mockClear(); mockPlayer.pause.mockClear();
        await act(async()=>store.set(start));
        await layoutCaptionRows();
        if(mode==='pause throws') mockPlayer.pause.mockImplementationOnce(()=>{throw Error();});
        if(mode==='status'||mode==='pause throws') await act(async()=>{mockStatus({status:'error'});mockStatus({status:'readyToPlay'});});
        if(mode==='read') broken=true;
        for(const t of mode==='crossing'?[target-.016,target+.001,target+.017,target+.033]:[target,target,target]){
            time=t;
            await act(async()=>jest.advanceTimersByTimeAsync(16));
        }
        expect(ready).not.toHaveBeenCalledWith(true);
        if(mode==='late'){
            await act(async()=>jest.advanceTimersByTimeAsync(200));
            time=target+.2;
            await act(async()=>jest.advanceTimersByTimeAsync(16));
            expect(ready).toHaveBeenLastCalledWith(true);
            expect(writes).toHaveLength(1);
            return;
        }
        await act(async()=>jest.advanceTimersByTimeAsync(3100));
        expect(fail).toHaveBeenCalledTimes(1);
        expect(mockPlayer.pause).toHaveBeenCalled();
        if(mode!=='pause throws') expect(running).toBe(false);
        const attempts=mockPlayer.play.mock.calls.length;
        await act(async()=>{mockStatus({status:'readyToPlay'});mockFrame();});
        expect(mockPlayer.play).toHaveBeenCalledTimes(attempts);
    } finally {
        mockPlayer.play.mockReset(); mockPlayer.pause.mockReset();
        Object.defineProperty(mockPlayer,'currentTime',{configurable:true,writable:true,value:0});
        jest.useRealTimers();
    }
});

test('a comparison with zero clip gain cannot report playing readiness',async()=>{
    const view=preview(), ready=jest.fn(), fail=jest.fn();
    await act(async()=>root.render(<EditorMediaPreview {...view.props} playing clip={{...view.props.clip,volume:0}} onPreviewReady={ready} onPreviewError={fail}/>));
    await act(async()=>mockFrame());
    expect(ready).not.toHaveBeenCalledWith(true);
    expect(fail).toHaveBeenCalledTimes(1);
});

test.each([0,70,90,200])('a prepared cut waits for its own player and tolerates %i ms delayed observation', async delay=>{
    jest.useFakeTimers();
    const next={...mockPlayer, currentTime:0, play:jest.fn(), pause:jest.fn()};
    let moving=false;
    Object.defineProperty(next,'playbackRate',{set:(value:number)=>{moving=value>0;}});
    next.pause.mockImplementation(()=>{moving=false;});
    mockQueue.push(mockPlayer,next);
    try {
        const store=createFrameStore(), timeline=webSequenceV3(), ready=jest.fn(), fail=jest.fn();
        const clip={...timeline.video[0],fadeIn:0};
        timeline.video=[{...clip,len:60},{...clip,id:'next',start:60,in:61,len:90}];
        const render=(playing:boolean)=>root.render(<PlaybackPreview api={{request:jest.fn()}} timeline={timeline} prepareCuts
            localMediaUris={{m:'file:///m'}} frameStore={store} playing={playing} onPreviewReady={ready} onPreviewError={fail}/>);
        await act(async()=>render(true));
        await layoutCanvas();
        await act(async()=>{mockFrames.get(mockPlayer)!();mockFrames.get(next)!();});
        expect(next.currentTime).toBeCloseTo(61/timeline.fps);
        expect(next).toMatchObject({muted:true,volume:0});
        expect(moving).toBe(false);
        expect(next.play).not.toHaveBeenCalled();
        await act(async()=>store.set(60));
        await layoutCaptionRows();
        await act(async()=>render(false));
        mockPlayer.currentTime=2.064;
        await act(async()=>jest.advanceTimersByTimeAsync(150));
        expect(next.play).not.toHaveBeenCalled();
        expect(ready).toHaveBeenLastCalledWith(false);
        await act(async()=>render(true));
        if (!delay) {
            store.comparison.retire();
            await act(async()=>{mockStatus({status:'readyToPlay'});await jest.advanceTimersByTimeAsync(80);});
            expect(next.play).not.toHaveBeenCalled();
            expect(next).toMatchObject({muted:true,volume:0});
            expect(store.get()).toBe(60);
            return;
        }
        await act(async()=>jest.advanceTimersByTimeAsync(40));
        expect(next.play).toHaveBeenCalledTimes(1);
        expect(moving).toBe(true);
        expect(next).toMatchObject({muted:false});
        await act(async()=>jest.advanceTimersByTimeAsync(delay));
        next.currentTime+=delay/1000;
        await act(async()=>jest.advanceTimersByTimeAsync(16));
        expect(ready).toHaveBeenLastCalledWith(true,'next');
        expect(store.get()).toBe(60+Math.floor(delay*timeline.fps/1000));
        expect(fail).not.toHaveBeenCalled();
    } finally { mockQueue.length=0; jest.useRealTimers(); }
});

test('failed Pause at a join retires playback and cannot resume muted',async()=>{
    jest.useFakeTimers();
    const next={...mockPlayer,currentTime:0,play:jest.fn(),pause:jest.fn()};
    mockQueue.push(mockPlayer,next);
    try {
        const store=createFrameStore(), timeline=webSequenceV3(), ready=jest.fn(), fail=jest.fn();
        const clip={...timeline.video[0],fadeIn:0};
        timeline.video=[{...clip,len:60},{...clip,id:'next',start:60,in:61,len:90}];
        const render=(playing:boolean)=>root.render(<PlaybackPreview api={{request:jest.fn()}} timeline={timeline} prepareCuts
            localMediaUris={{m:'file:///m'}} frameStore={store} playing={playing} onPreviewReady={ready} onPreviewError={fail}/>);
        await act(async()=>render(true));
        await layoutCanvas();
        await act(async()=>{mockFrames.get(mockPlayer)!();mockFrames.get(next)!();});
        await act(async()=>store.set(60));
        await layoutCaptionRows();
        await act(async()=>jest.advanceTimersByTimeAsync(40));
        expect(next.play).toHaveBeenCalledTimes(1);
        next.pause.mockImplementation(()=>{throw Error('pause');});
        await act(async()=>render(false));
        expect(fail).toHaveBeenCalledTimes(1);
        expect(next).toMatchObject({muted:true});
        next.currentTime+=.2;
        await act(async()=>render(true));
        await act(async()=>jest.advanceTimersByTimeAsync(50));
        expect(store.get()).toBe(60);
        expect(next.play).toHaveBeenCalledTimes(1);
    } finally {mockQueue.length=0; jest.useRealTimers();}
});

test.each(['stopped','drift','jump','running','closed','early'])('comparison holds a verified pause or retires: %s',async mode=>{
    jest.useFakeTimers();
    const player={...mockPlayer,playing:false,currentTime:0,play:jest.fn(),pause:jest.fn()};
    player.play.mockImplementation(()=>{player.playing=true;});
    player.pause.mockImplementation(()=>{if(mode!=='running') player.playing=false; if(mode==='jump' && player.currentTime===.25) player.currentTime+=.2;});
    mockQueue.push(player);
    const store=createFrameStore(), ready=jest.fn(), fail=jest.fn();
    try {
        const view=preview();
        const render=(playing:boolean)=>root.render(<EditorMediaPreview {...view.props} playing={playing}
            frameStore={store} onPreviewReady={ready} onPreviewError={fail}/>);
        await act(async()=>render(true));
        await act(async()=>mockFrame());
        expect(player.play).toHaveBeenCalledTimes(1);
        await act(async()=>jest.advanceTimersByTimeAsync(mode==='early'?16:250));
        player.currentTime=.25;
        if(mode==='closed') store.comparison.retire();
        else await act(async()=>render(false));
        expect(player).toMatchObject({muted:true,volume:0});
        if(mode==='drift') player.currentTime=1.24;
        await act(async()=>{mockStatus({status:'readyToPlay'});await jest.advanceTimersByTimeAsync(80);});
        if(mode==='stopped'){
            expect(store.comparison.anchor?.frame).toBe(7);
            expect(store.comparison.anchor?.fractionMs).toBeCloseTo(1000/60);
            expect(ready).toHaveBeenLastCalledWith(true);
            await act(async()=>render(true));
            expect(player.play).toHaveBeenCalledTimes(2);
        } else {
            expect(player.play).toHaveBeenCalledTimes(1);
            if(mode!=='closed') expect(fail).toHaveBeenCalledTimes(1);
        }
    } finally {mockQueue.length=0; jest.useRealTimers();}
});

test('Both holds a three-frame shot silently without failing or changing the edit',async()=>{
    expect(require('react-native').Platform.OS).toBe('ios');
    mockDecode.mockResolvedValue([{...thumbnail(),actualTime:0}]);
    const store=createFrameStore(0,true), view=preview(), ready=jest.fn(), fail=jest.fn();
    const player={...mockPlayer,currentTime:0,play:jest.fn(),pause:jest.fn()};
    mockQueue.push(player);
    await act(async()=>root.render(<EditorMediaPreview {...view.props} playing frameStore={store}
        clip={{...view.props.clip,len:3}} onPreviewReady={ready} onPreviewError={fail}/>));
    expect(ready).not.toHaveBeenCalledWith(true);
    await act(async()=>mockLoad({source:{width:108,height:192}}));
    expect(ready).toHaveBeenLastCalledWith(true);
    expect(player.play).not.toHaveBeenCalled();
    expect(player).toMatchObject({muted:true,volume:0});
    expect(fail).not.toHaveBeenCalled();
});

test.each([[4,2.12],[5,2.15],[6,2.19],[4,2.21],[5,2.21],[6,2.21]])('Both rejects a premature %i-frame join sample at %f',async (len,sample)=>{
    jest.useFakeTimers();
    const store=createFrameStore(60,true), view=preview(), ready=jest.fn(), fail=jest.fn();
    const player={...mockPlayer,currentTime:0,play:jest.fn(),pause:jest.fn()};
    mockQueue.push(player);
    try {
        await act(async()=>root.render(<EditorMediaPreview {...view.props} playing standby={false} frameStore={store}
            clip={{...view.props.clip,start:60,in:60,len}} onPreviewReady={ready} onPreviewError={fail}/>));
        await act(async()=>{mockFrame();await jest.advanceTimersByTimeAsync(16);});
        expect(player.play).toHaveBeenCalledTimes(1);
        player.currentTime=sample;
        await act(async()=>jest.advanceTimersByTimeAsync(16));
        expect(player).toMatchObject({muted:true,volume:0});
        expect(ready).toHaveBeenLastCalledWith(false);
        expect(fail).toHaveBeenCalledTimes(1);
        expect(store.get()).toBe(60);
    } finally {mockQueue.length=0; jest.useRealTimers();}
});

test.each([0, .5, 1, NaN])('first output rechecks the paused target at %s', async sample=>{
    const view=preview(), ready=jest.fn(), fail=jest.fn();
    const player={...mockPlayer,currentTime:0,play:jest.fn(),pause:jest.fn()};
    const rate=jest.fn();
    Object.defineProperty(player,'playbackRate',{set:rate});
    mockQueue.push(player);
    const render=(playing:boolean)=>root.render(<EditorMediaPreview {...view.props} playing={playing}
        onPreviewReady={ready} onPreviewError={fail}/>);
    await act(async()=>render(false));
    await act(async()=>mockFrame());
    player.currentTime=sample;
    await act(async()=>render(true));
    expect(rate).toHaveBeenCalledTimes(sample===0?1:0);
    expect(player.play).toHaveBeenCalledTimes(sample===0?1:0);
    if(sample!==0) expect(player).toMatchObject({muted:true,volume:0});
});

test('a previous thumbnail cannot qualify a two-frame shot',async()=>{
    const view=preview(), ready=jest.fn(), fail=jest.fn(), old=thumbnail();
    mockDecode.mockResolvedValue([{...old,actualTime:0}]);
    await act(async()=>root.render(<EditorMediaPreview {...view.props} playing frameStore={createFrameStore(0,true)}
        clip={{...view.props.clip,in:60,len:2}} onPreviewReady={ready} onPreviewError={fail}/>));
    expect(ready).not.toHaveBeenCalledWith(true);
    expect(fail).toHaveBeenCalledTimes(1);
    expect(old.release).toHaveBeenCalledTimes(1);
});

test.each([1,.5,2])('still excludes the adjacent source timestamp at rate %s', async rate=>{
    const view=preview(), ready=jest.fn(), fail=jest.fn();
    const frame={...thumbnail(),actualTime:(31+rate)/30};
    mockDecode.mockResolvedValue([frame]);
    await act(async()=>root.render(<EditorMediaPreview {...view.props} playing frameStore={createFrameStore(0,true)}
        clip={{...view.props.clip,in:31,len:2,rate}} onPreviewReady={ready} onPreviewError={fail}/>));
    expect(frame.release).toHaveBeenCalledTimes(1);
    expect(fail).toHaveBeenCalledTimes(1);
    expect(ready).not.toHaveBeenCalledWith(true);
});
test.each([4,5,6])('Both finishes a verified delayed sample of a %i-frame join on the first sample after a stall',async len=>{
    jest.useFakeTimers();
    const store=createFrameStore(60,true), view=preview(), ready=jest.fn(), fail=jest.fn();
    const player={...mockPlayer,currentTime:0,play:jest.fn(),pause:jest.fn()};
    mockQueue.push(player);
    try {
        await act(async()=>root.render(<EditorMediaPreview {...view.props} playing standby={false} frameStore={store}
            clip={{...view.props.clip,start:60,in:60,len}} onPreviewReady={ready} onPreviewError={fail}/>));
        await act(async()=>{mockFrame();await jest.advanceTimersByTimeAsync(16);});
        expect(player.play).toHaveBeenCalledTimes(1);
        const finish=jest.fn(()=>{
            expect(player).toMatchObject({muted:true,volume:0});
            return true;
        });
        store.comparison.finishedJoin=finish;
        const clock=jest.spyOn(performance,'now').mockReturnValue(performance.now()+200);
        player.currentTime=2.2;
        await act(async()=>jest.advanceTimersByTimeAsync(16));
        expect(player).toMatchObject({muted:true,volume:0});
        expect(ready).toHaveBeenLastCalledWith(false);
        expect(finish).toHaveBeenCalledWith(view.props.clip.id);
        expect(fail).not.toHaveBeenCalled();
        clock.mockRestore();
        expect(store.get()).toBe(60);
    } finally {mockQueue.length=0; jest.useRealTimers();}
});

function fakePlayer(initial = 0) {
    const listeners = new Set<(event: { status: string }) => void>();
    const player = {
        status: 'readyToPlay', currentTime: initial, playing: false, muted: false, volume: 1, playbackRate: 1,
        play: jest.fn(() => { player.playing = true; }),
        pause: jest.fn(() => { player.playing = false; }),
        generateThumbnailsAsync: mockDecode,
        addListener: jest.fn((name: string, listener: (event: { status: string }) => void) => {
            if (name === 'statusChange') listeners.add(listener);
            return { remove: jest.fn(() => { listeners.delete(listener); }) };
        }),
        emit(status: string) {
            player.status = status;
            for (const listener of [...listeners]) listener({ status });
        },
    };
    return player;
}

const pressButton = async (label: string) => {
    const matches = root.container.queryAll(node => node.props.accessibilityLabel === label && typeof node.props.onClick === 'function');
    expect(matches).toHaveLength(1);
    await act(async () => matches[0].props.onClick({ nativeEvent: {}, currentTarget: 1, target: 1 }));
};

const layoutCanvas = async () => {
    const host = root.container.queryAll(node => typeof node.props.onLayout === 'function');
    expect(host.length).toBeGreaterThan(0);
    await act(async () => host[0].props.onLayout({ nativeEvent: { layout: { width: 320, height: 190 } } }));
    // BestCutCanvas mounts the inner playback surface only after its own layout.
    const canvas = root.container.queryAll(n => n.props.testID === 'best-cut-canvas')[0];
    if (canvas) {
        const preview = root.container.queryAll(n => typeof n.props.onLayout === 'function' && StyleSheet.flatten(n.props.style)?.position === 'absolute')[0];
        const { width, height } = StyleSheet.flatten(canvas.props.style);
        await act(async () => preview.props.onLayout({ nativeEvent: { layout: { width, height } } }));
    }
    await layoutCaptionRows();
};

const layoutCaptionRows = async () => {
    const rows = root.container.queryAll(n => n.props.numberOfLines === 1 && typeof n.props.onLayout === 'function');
    await act(async () => rows.forEach(row => row.props.onLayout({ nativeEvent: { layout: { width: 180 } } })));
};

test.each(['loading', 'pause'])('comparison rejects a 150 ms jump in 16 ms captured during %s even after stillness', async mode => {
    jest.useFakeTimers();
    const store = createFrameStore(60, true), view = preview(), ready = jest.fn(), fail = jest.fn();
    const player = fakePlayer(0);
    mockQueue.push(player);
    try {
        const render = (playing: boolean) => root.render(<EditorMediaPreview {...view.props} playing={playing} standby={false}
            frameStore={store} clip={{ ...view.props.clip, start: 60, in: 60, len: 6 }} onPreviewReady={ready} onPreviewError={fail} />);
        await act(async () => render(true));
        await act(async () => { mockFrames.get(player as never)!(); await jest.advanceTimersByTimeAsync(16); });
        expect(player.play).toHaveBeenCalledTimes(1);
        await act(async () => jest.advanceTimersByTimeAsync(16));
        player.currentTime = 2.15;
        if (mode === 'loading') await act(async () => player.emit('loading'));
        else await act(async () => { store.comparison.pause(); render(false); });
        expect(player).toMatchObject({ muted: true, volume: 0, playing: false });
        expect(ready).toHaveBeenLastCalledWith(false);
        expect(fail).toHaveBeenCalledTimes(1);
        // Even if the player stays stationary at 2.150 and readyToPlay returns, never rebase to 2.150.
        await act(async () => {
            if (mode === 'loading') player.emit('readyToPlay');
            await jest.advanceTimersByTimeAsync(56);
        });
        player.currentTime = 2.166;
        await act(async () => jest.advanceTimersByTimeAsync(32));
        expect(player.play).toHaveBeenCalledTimes(1);
        expect(ready).not.toHaveBeenCalledWith(true);
        expect(store.get()).toBe(60);
        expect(store.comparison.anchor).toBeNull();
    } finally { mockQueue.length = 0; jest.useRealTimers(); }
});

test('comparison preserves legitimate stationary loading waits during an incomplete join', async () => {
    jest.useFakeTimers();
    const store = createFrameStore(60, true), view = preview(), ready = jest.fn(), fail = jest.fn();
    const player = fakePlayer(0);
    mockQueue.push(player);
    try {
        await act(async () => root.render(<EditorMediaPreview {...view.props} playing standby={false} frameStore={store}
            clip={{ ...view.props.clip, start: 60, in: 60, len: 6 }} onPreviewReady={ready} onPreviewError={fail} />));
        await act(async () => { mockFrames.get(player as never)!(); await jest.advanceTimersByTimeAsync(16); });
        expect(player.play).toHaveBeenCalledTimes(1);
        await act(async () => jest.advanceTimersByTimeAsync(16));
        // Stationary at 2.000 during buffering, then recovers after a 200 ms wait.
        await act(async () => player.emit('loading'));
        await act(async () => jest.advanceTimersByTimeAsync(240));
        expect(fail).not.toHaveBeenCalled();
        await act(async () => player.emit('readyToPlay'));
        expect(player.play).toHaveBeenCalledTimes(2);
        await act(async () => jest.advanceTimersByTimeAsync(16));
        player.currentTime = 2.016;
        await act(async () => jest.advanceTimersByTimeAsync(16));
        expect(ready).toHaveBeenLastCalledWith(true);
        expect(fail).not.toHaveBeenCalled();
        expect(store.comparison.anchor).toEqual({ id: view.props.clip.id, frame: 60, fractionMs: expect.closeTo(16, 4) });
    } finally { mockQueue.length = 0; jest.useRealTimers(); }
});

test.each([
    { mode: 'pause', targetMs: 26, rate: 1, expectedFrame: 6, remainingMs: 8 },
    { mode: 'buffering', targetMs: 26, rate: 1, expectedFrame: 6, remainingMs: 8 },
    { mode: 'pause', targetMs: 40, rate: 1, expectedFrame: 7, remainingMs: 27 },
    { mode: 'buffering', targetMs: 40, rate: 1, expectedFrame: 7, remainingMs: 27 },
    { mode: 'pause', targetMs: 26, rate: 0.5, expectedFrame: 6, remainingMs: 8 },
    { mode: 'pause', targetMs: 26, rate: 2, expectedFrame: 6, remainingMs: 8 },
    { mode: 'buffering', targetMs: 40, rate: 2, expectedFrame: 7, remainingMs: 27 },
])('resumed incomplete join restores frame and fraction once ($mode, $targetMs ms, $rate x)', async ({ mode, targetMs, rate, expectedFrame, remainingMs }) => {
    jest.useFakeTimers();
    const stores: ReturnType<typeof createFrameStore>[] = [];
    const spy = jest.spyOn(editorFrameStore, 'createFrameStore').mockImplementation((initial, keepBoth) => {
        const created = createFrameStore(initial, keepBoth);
        stores.push(created);
        return created;
    });
    const pa = fakePlayer(0), pb = fakePlayer(0), pc = fakePlayer(0);
    mockQueue.push(pa, pb, pc);
    try {
        const both = webSequenceV3(), base = { ...both.video[0], fadeIn: 0 };
        both.video = [
            { ...base, id: 'a', start: 0, in: 0, len: 6 },
            { ...base, id: 'b', start: 6, in: 60, len: 30, rate },
            { ...base, id: 'c', start: 36, in: 120, len: 30 },
        ];
        await act(async () => root.render(<OpeningComparison api={{ request: jest.fn(), stream: jest.fn(), getBalance: jest.fn() }}
            uris={{ m: 'file:///m' }} both={both} shorter={both} first="A" second="B" onClose={jest.fn()} onApply={jest.fn()} />));
        await layoutCanvas();
        const store = stores[stores.length - 1];
        await act(async () => { mockFrames.get(pa as never)!(); mockFrames.get(pb as never)!(); });
        await pressButton(t('editor.play'));
        await act(async () => jest.advanceTimersByTimeAsync(200));
        expect(store.get()).toBe(6);
        await act(async () => jest.advanceTimersByTimeAsync(16));
        expect(pb.play).toHaveBeenCalledTimes(1);
        // Play 10 ms real time into incoming clip b, then interrupt with Pause or buffering.
        await act(async () => jest.advanceTimersByTimeAsync(10));
        pb.currentTime = 2 + 0.01 * rate;
        if (mode === 'pause') {
            await pressButton(t('editor.pause'));
            await act(async () => jest.advanceTimersByTimeAsync(40));
            expect(store.comparison.anchor).toBeNull();
            await pressButton(t('editor.play'));
        } else {
            await act(async () => pb.emit('loading'));
            await act(async () => jest.advanceTimersByTimeAsync(72));
            expect(store.comparison.anchor).toBeNull();
            await act(async () => pb.emit('readyToPlay'));
        }
        expect(pb.play).toHaveBeenCalledTimes(2);
        const deltaMs = targetMs - 10;
        if (deltaMs > 16) {
            await act(async () => jest.advanceTimersByTimeAsync(16));
            await act(async () => jest.advanceTimersByTimeAsync(deltaMs - 16));
            pb.currentTime = 2 + (targetMs / 1000) * rate;
            await act(async () => jest.advanceTimersByTimeAsync(16 - (deltaMs % 16 || 16)));
        } else {
            await act(async () => jest.advanceTimersByTimeAsync(deltaMs - 1));
            pb.currentTime = 2 + (targetMs / 1000) * rate;
            await act(async () => jest.advanceTimersByTimeAsync(17 - deltaMs));
        }
        expect(store.get()).toBe(expectedFrame);
        expect(store.comparison.anchor).toBeNull();
        expect(root.container.queryAll(node => node.props.accessibilityLabel === t('bestCut.second'))[0].props.accessibilityState.disabled).toBe(false);
        // Next frame tick must use only the remaining fractional milliseconds, not a full 34 ms frame.
        await act(async () => jest.advanceTimersByTimeAsync(remainingMs - 1));
        expect(store.get()).toBe(expectedFrame);
        await act(async () => jest.advanceTimersByTimeAsync(1));
        expect(store.get()).toBe(expectedFrame + 1);
    } finally { spy.mockRestore(); mockQueue.length = 0; jest.useRealTimers(); }
});

test('resumed incomplete join preserves terminal delayed-end handoff without carrying debt into successor', async () => {
    jest.useFakeTimers();
    const stores: ReturnType<typeof createFrameStore>[] = [];
    const spy = jest.spyOn(editorFrameStore, 'createFrameStore').mockImplementation((initial, keepBoth) => {
        const created = createFrameStore(initial, keepBoth);
        stores.push(created);
        return created;
    });
    const pa = fakePlayer(0), pb = fakePlayer(0), pc = fakePlayer(0);
    mockQueue.push(pa, pb, pc);
    try {
        const both = webSequenceV3(), base = { ...both.video[0], fadeIn: 0 };
        both.video = [
            { ...base, id: 'a', start: 0, in: 0, len: 6 },
            { ...base, id: 'b', start: 6, in: 60, len: 6 },
            { ...base, id: 'c', start: 12, in: 120, len: 30 },
        ];
        await act(async () => root.render(<OpeningComparison api={{ request: jest.fn(), stream: jest.fn(), getBalance: jest.fn() }}
            uris={{ m: 'file:///m' }} both={both} shorter={both} first="A" second="B" onClose={jest.fn()} onApply={jest.fn()} />));
        await layoutCanvas();
        const store = stores[stores.length - 1];
        await act(async () => { mockFrames.get(pa as never)!(); mockFrames.get(pb as never)!(); });
        await pressButton(t('editor.play'));
        await act(async () => jest.advanceTimersByTimeAsync(200));
        expect(store.get()).toBe(6);
        await act(async () => jest.advanceTimersByTimeAsync(16));
        expect(pb.play).toHaveBeenCalledTimes(1);
        await act(async () => jest.advanceTimersByTimeAsync(10));
        pb.currentTime = 2.01;
        await pressButton(t('editor.pause'));
        await act(async () => jest.advanceTimersByTimeAsync(40));
        await pressButton(t('editor.play'));
        expect(pb.play).toHaveBeenCalledTimes(2);
        // Full remaining 190 ms elapses before the first moving sample reaches exclusive end 2.200.
        await act(async () => jest.advanceTimersByTimeAsync(190));
        pb.currentTime = 2.2;
        await act(async () => jest.advanceTimersByTimeAsync(16));
        expect(pb).toMatchObject({ muted: true, volume: 0, playing: false });
        expect(store.get()).toBe(12);
        expect(store.comparison.anchor).toBeNull();
        // Successor c starts fresh with zero carried debt from b.
        await act(async () => { mockFrames.get(pc as never)!(); await jest.advanceTimersByTimeAsync(32); });
        expect(pc.play).toHaveBeenCalledTimes(1);
        await act(async () => jest.advanceTimersByTimeAsync(16));
        pc.currentTime = 4.016;
        await act(async () => jest.advanceTimersByTimeAsync(16));
        expect(store.get()).toBe(12);
        expect(store.comparison.anchor).toBeNull();
    } finally { spy.mockRestore(); mockQueue.length = 0; jest.useRealTimers(); }
});

test('failed pause/loading capture during Second join stops and falls back to Both', async () => {
    jest.useFakeTimers();
    const pa1 = fakePlayer(0), pb1 = fakePlayer(0), pa2 = fakePlayer(0), pb2 = fakePlayer(0), pa3 = fakePlayer(0);
    mockQueue.push(pa1, pb1, pa2, pb2, pa3);
    const apply = jest.fn();
    try {
        const both = webSequenceV3(), base = { ...both.video[0], fadeIn: 0 };
        both.video = [
            { ...base, id: 'a', start: 0, in: 0, len: 6 },
            { ...base, id: 'b', start: 6, in: 60, len: 6 },
            { ...base, id: 'c', start: 12, in: 120, len: 30 },
        ];
        await act(async () => root.render(<OpeningComparison api={{ request: jest.fn(), stream: jest.fn(), getBalance: jest.fn() }}
            uris={{ m: 'file:///m' }} both={both} shorter={both} first="A" second="B" onClose={jest.fn()} onApply={apply} />));
        await layoutCanvas();
        await act(async () => { mockFrames.get(pa1 as never)!(); mockFrames.get(pb1 as never)!(); });
        await pressButton(t('bestCut.second'));
        await layoutCanvas();
        await act(async () => { mockFrames.get(pa2 as never)!(); mockFrames.get(pb2 as never)!(); });
        await pressButton(t('editor.play'));
        await act(async () => jest.advanceTimersByTimeAsync(200));
        await act(async () => jest.advanceTimersByTimeAsync(16));
        expect(pb2.play).toHaveBeenCalledTimes(1);
        await act(async () => jest.advanceTimersByTimeAsync(16));
        pb2.currentTime = 2.15;
        await act(async () => pb2.emit('loading'));
        expect(pb2).toMatchObject({ muted: true, volume: 0, playing: false });
        expect(root.container.queryAll(node => node.children.includes(t('bestCut.secondUnavailable'))).length).toBeGreaterThan(0);
        expect(root.container.queryAll(node => node.props.accessibilityLabel === t('bestCut.applyBoth'))).toHaveLength(1);
        expect(apply).not.toHaveBeenCalled();
        // Post-fallback Retry -> Both ready -> re-select Second -> ready -> explicit Apply.
        const pa4 = fakePlayer(0), pb4 = fakePlayer(0), pa5 = fakePlayer(0), pb5 = fakePlayer(0);
        mockQueue.push(pa4, pb4, pa5, pb5);
        await pressButton(t('bestCut.retryPreview'));
        await layoutCanvas();
        await act(async () => { mockFrames.get(pa4 as never)!(); mockFrames.get(pb4 as never)!(); });
        await pressButton(t('bestCut.second'));
        await layoutCanvas();
        await act(async () => { mockFrames.get(pa5 as never)!(); mockFrames.get(pb5 as never)!(); });
        await pressButton(t('bestCut.applySecond'));
        expect(apply).toHaveBeenCalledTimes(1);
        expect(apply).toHaveBeenCalledWith(true);
    } finally { mockQueue.length = 0; jest.useRealTimers(); }
});

test.each([false, true])('incomplete join deliberate pause clears checking at 40 ms, survives >3 s, and resumes without premature Apply (Second=%s)', async second => {
    jest.useFakeTimers();
    const stores: ReturnType<typeof createFrameStore>[] = [];
    const spy = jest.spyOn(editorFrameStore, 'createFrameStore').mockImplementation((initial, keepBoth) => {
        const created = createFrameStore(initial, keepBoth);
        stores.push(created);
        return created;
    });
    const pa1 = fakePlayer(0), pb1 = fakePlayer(0), pc1 = fakePlayer(0);
    const pa2 = fakePlayer(0), pb2 = fakePlayer(0), pc2 = fakePlayer(0);
    mockQueue.push(...(second ? [pa1, pb1, pa2, pb2, pc2] : [pa1, pb1, pc1]));
    const apply = jest.fn();
    const visible = (value: string) => root.container.queryAll(node => node.children.includes(value)).length > 0;
    try {
        const both = webSequenceV3(), base = { ...both.video[0], fadeIn: 0 };
        both.video = [
            { ...base, id: 'a', start: 0, in: 0, len: 6 },
            { ...base, id: 'b', start: 6, in: 60, len: 30 },
            { ...base, id: 'c', start: 36, in: 120, len: 30 },
        ];
        await act(async () => root.render(<OpeningComparison api={{ request: jest.fn(), stream: jest.fn(), getBalance: jest.fn() }}
            uris={{ m: 'file:///m' }} both={both} shorter={both} first="A" second="B" onClose={jest.fn()} onApply={apply} />));
        await layoutCanvas();
        await act(async () => { mockFrames.get(pa1 as never)!(); mockFrames.get(pb1 as never)!(); });
        if (second) {
            await pressButton(t('bestCut.second'));
            await layoutCanvas();
            await act(async () => { mockFrames.get(pa2 as never)!(); mockFrames.get(pb2 as never)!(); });
        }
        const pb = second ? pb2 : pb1;
        const store = stores[stores.length - 1];
        await pressButton(t('editor.play'));
        await act(async () => jest.advanceTimersByTimeAsync(200));
        expect(store.get()).toBe(6);
        await act(async () => jest.advanceTimersByTimeAsync(16));
        expect(pb.play).toHaveBeenCalledTimes(1);
        await act(async () => jest.advanceTimersByTimeAsync(10));
        pb.currentTime = 2.01;
        await pressButton(t('editor.pause'));
        expect(visible(t('bestCut.checkPosition'))).toBe(true);
        await act(async () => jest.advanceTimersByTimeAsync(40));
        expect(visible(t('bestCut.checkPosition'))).toBe(false);
        if (second) {
            expect(root.container.queryAll(node => node.props.accessibilityLabel === t('bestCut.applySecond'))[0].props.accessibilityState.disabled).toBe(true);
        }
        // Hold deliberate pause well past 3000 ms; must not falsely fail or drop selection.
        await act(async () => jest.advanceTimersByTimeAsync(3500));
        expect(pb).toMatchObject({ muted: true, volume: 0, playing: false });
        expect(visible(t('bestCut.pauseFailed'))).toBe(false);
        expect(visible(t('bestCut.secondPauseFailed'))).toBe(false);
        if (second) {
            expect(root.container.queryAll(node => node.props.accessibilityLabel === t('bestCut.applySecond'))).toHaveLength(1);
            expect(root.container.queryAll(node => node.props.accessibilityLabel === t('bestCut.applySecond'))[0].props.accessibilityState.disabled).toBe(true);
        }
        await pressButton(t('editor.play'));
        expect(pb.play).toHaveBeenCalledTimes(2);
        await act(async () => jest.advanceTimersByTimeAsync(15));
        pb.currentTime = 2.026;
        await act(async () => jest.advanceTimersByTimeAsync(1));
        expect(store.get()).toBe(6);
        expect(store.comparison.anchor).toBeNull();
        await act(async () => jest.advanceTimersByTimeAsync(7));
        expect(store.get()).toBe(6);
        await act(async () => jest.advanceTimersByTimeAsync(1));
        expect(store.get()).toBe(7);
        expect(apply).not.toHaveBeenCalled();
    } finally { spy.mockRestore(); mockQueue.length = 0; jest.useRealTimers(); }
});

test.each(['resume', 'stall'])('incomplete join paused until 2970 ms gets a fresh bounded active timeout on Play (%s)', async mode => {
    jest.useFakeTimers();
    const stores: ReturnType<typeof createFrameStore>[] = [];
    const spy = jest.spyOn(editorFrameStore, 'createFrameStore').mockImplementation((initial, keepBoth) => {
        const created = createFrameStore(initial, keepBoth);
        stores.push(created);
        return created;
    });
    const pa = fakePlayer(0), pb = fakePlayer(0), pc = fakePlayer(0);
    mockQueue.push(pa, pb, pc);
    const visible = (value: string) => root.container.queryAll(node => node.children.includes(value)).length > 0;
    try {
        const both = webSequenceV3(), base = { ...both.video[0], fadeIn: 0 };
        both.video = [
            { ...base, id: 'a', start: 0, in: 0, len: 6 },
            { ...base, id: 'b', start: 6, in: 60, len: 30 },
            { ...base, id: 'c', start: 36, in: 120, len: 30 },
        ];
        await act(async () => root.render(<OpeningComparison api={{ request: jest.fn(), stream: jest.fn(), getBalance: jest.fn() }}
            uris={{ m: 'file:///m' }} both={both} shorter={both} first="A" second="B" onClose={jest.fn()} onApply={jest.fn()} />));
        await layoutCanvas();
        const store = stores[stores.length - 1];
        await act(async () => { mockFrames.get(pa as never)!(); mockFrames.get(pb as never)!(); });
        await pressButton(t('editor.play'));
        await act(async () => jest.advanceTimersByTimeAsync(200));
        await act(async () => jest.advanceTimersByTimeAsync(16));
        await act(async () => jest.advanceTimersByTimeAsync(10));
        pb.currentTime = 2.01;
        await pressButton(t('editor.pause'));
        await act(async () => jest.advanceTimersByTimeAsync(2970));
        expect(visible(t('bestCut.pauseFailed'))).toBe(false);
        await pressButton(t('editor.play'));
        expect(pb.play).toHaveBeenCalledTimes(2);
        if (mode === 'resume') {
            // Advance past the stale 3000 ms wall mark (2970 + 16 + 16 = 3002 ms) before first motion arrives.
            await act(async () => jest.advanceTimersByTimeAsync(31));
            pb.currentTime = 2.026;
            await act(async () => jest.advanceTimersByTimeAsync(1));
            expect(visible(t('editor.previewunavailable'))).toBe(false);
            expect(store.get()).toBe(6);
            await act(async () => jest.advanceTimersByTimeAsync(8));
            expect(store.get()).toBe(7);
        } else {
            // Genuine stall after resume must survive past old 3000 ms mark, show slow notice at 1500 ms, and fail at 3000 ms.
            await act(async () => jest.advanceTimersByTimeAsync(100));
            expect(visible(t('editor.previewunavailable'))).toBe(false);
            await act(async () => jest.advanceTimersByTimeAsync(1500));
            expect(visible(t('bestCut.stillLoading'))).toBe(true);
            await act(async () => jest.advanceTimersByTimeAsync(1500));
            expect(visible(t('editor.previewunavailable'))).toBe(true);
            expect(pb).toMatchObject({ muted: true, volume: 0, playing: false });
        }
    } finally { spy.mockRestore(); mockQueue.length = 0; jest.useRealTimers(); }
});

test('repeated pause and buffering interruptions on one incomplete join preserve total fraction', async () => {
    jest.useFakeTimers();
    const stores: ReturnType<typeof createFrameStore>[] = [];
    const spy = jest.spyOn(editorFrameStore, 'createFrameStore').mockImplementation((initial, keepBoth) => {
        const created = createFrameStore(initial, keepBoth);
        stores.push(created);
        return created;
    });
    const pa = fakePlayer(0), pb = fakePlayer(0), pc = fakePlayer(0);
    mockQueue.push(pa, pb, pc);
    try {
        const both = webSequenceV3(), base = { ...both.video[0], fadeIn: 0 };
        both.video = [
            { ...base, id: 'a', start: 0, in: 0, len: 6 },
            { ...base, id: 'b', start: 6, in: 60, len: 30 },
            { ...base, id: 'c', start: 36, in: 120, len: 30 },
        ];
        await act(async () => root.render(<OpeningComparison api={{ request: jest.fn(), stream: jest.fn(), getBalance: jest.fn() }}
            uris={{ m: 'file:///m' }} both={both} shorter={both} first="A" second="B" onClose={jest.fn()} onApply={jest.fn()} />));
        await layoutCanvas();
        const store = stores[stores.length - 1];
        await act(async () => { mockFrames.get(pa as never)!(); mockFrames.get(pb as never)!(); });
        await pressButton(t('editor.play'));
        await act(async () => jest.advanceTimersByTimeAsync(216));
        // 1st interruption: pause at 8 ms, hold 3100 ms, resume.
        await act(async () => jest.advanceTimersByTimeAsync(8));
        pb.currentTime = 2.008;
        await pressButton(t('editor.pause'));
        await act(async () => jest.advanceTimersByTimeAsync(3100));
        await pressButton(t('editor.play'));
        // 2nd interruption: pause at 14 ms total, hold 2970 ms, resume.
        await act(async () => jest.advanceTimersByTimeAsync(6));
        pb.currentTime = 2.014;
        await pressButton(t('editor.pause'));
        await act(async () => jest.advanceTimersByTimeAsync(2970));
        await pressButton(t('editor.play'));
        // 3rd interruption: buffering at 14 ms, recover after 72 ms, then advance 12 ms to 26 ms total.
        await act(async () => pb.emit('loading'));
        await act(async () => jest.advanceTimersByTimeAsync(72));
        await act(async () => pb.emit('readyToPlay'));
        await act(async () => jest.advanceTimersByTimeAsync(15));
        pb.currentTime = 2.026;
        await act(async () => jest.advanceTimersByTimeAsync(1));
        expect(store.get()).toBe(6);
        await act(async () => jest.advanceTimersByTimeAsync(7));
        expect(store.get()).toBe(6);
        await act(async () => jest.advanceTimersByTimeAsync(1));
        expect(store.get()).toBe(7);
    } finally { spy.mockRestore(); mockQueue.length = 0; jest.useRealTimers(); }
});

test.each(['join', 'established'])('final position read before audible resume rejects consecutive getter drift past pausedLimit (%s)', async mode => {
    jest.useFakeTimers();
    const store = createFrameStore(mode === 'join' ? 60 : 0, true), view = preview(), ready = jest.fn(), fail = jest.fn();
    const player = fakePlayer(0);
    let reads: number[] = [];
    let current = mode === 'join' ? 2 : 0;
    Object.defineProperty(player, 'currentTime', {
        configurable: true,
        get: () => (reads.length ? reads.shift()! : current),
        set: (value: number) => { current = value; },
    });
    mockQueue.push(player);
    try {
        const clip = mode === 'join' ? { ...view.props.clip, start: 60, in: 60, len: 30 } : view.props.clip;
        const render = (playing: boolean) => root.render(<EditorMediaPreview {...view.props} playing={playing}
            standby={mode === 'join' ? false : undefined} frameStore={store} clip={clip} onPreviewReady={ready} onPreviewError={fail} />);
        await act(async () => render(true));
        await act(async () => { mockFrames.get(player as never)!(); await jest.advanceTimersByTimeAsync(16); });
        expect(player.play).toHaveBeenCalledTimes(1);
        await act(async () => jest.advanceTimersByTimeAsync(16));
        // Pause right at the elapsed ceiling (join: 16 ms elapsed -> +0.020 s; established: 32 ms elapsed -> +0.036 s).
        const ceiling = mode === 'join' ? 2.02 : 0.036;
        current = ceiling;
        await act(async () => { store.comparison.pause(); render(false); });
        await act(async () => jest.advanceTimersByTimeAsync(40));
        expect(fail).not.toHaveBeenCalled();
        // On resume, valid() and/or sample read see ceiling, then startPlayback's final read drifts +0.003 past pausedLimit.
        reads = mode === 'join' ? [ceiling, ceiling, ceiling + 0.003] : [ceiling, ceiling + 0.003];
        store.comparison.held = false;
        await act(async () => render(true));
        expect(fail).toHaveBeenCalledTimes(1);
        expect(player.play).toHaveBeenCalledTimes(1);
        expect(player).toMatchObject({ muted: true, volume: 0, playing: false });
    } finally { mockQueue.length = 0; jest.useRealTimers(); }
});

test.each([
    { second: false, when: 'during' as const, recover: false },
    { second: true, when: 'during' as const, recover: false },
    { second: false, when: 'after' as const, recover: false },
    { second: true, when: 'after' as const, recover: false },
    { second: false, when: 'during' as const, recover: true },
    { second: true, when: 'after' as const, recover: true },
])('paused established clip entering loading $when 40 ms verify (second=$second, recover=$recover) never deadlocks (QA-13-01 / A13)', async ({ second, when, recover }) => {
    jest.useFakeTimers();
    const stores: ReturnType<typeof createFrameStore>[] = [];
    const spy = jest.spyOn(editorFrameStore, 'createFrameStore').mockImplementation((initial, keepBoth) => {
        const created = createFrameStore(initial, keepBoth);
        stores.push(created);
        return created;
    });
    const pa = fakePlayer(0), pb = fakePlayer(2), pa2 = fakePlayer(0), pb2 = fakePlayer(2), paRetry = fakePlayer(0), pbRetry = fakePlayer(2);
    mockQueue.push(pa, pb, pa2, pb2, paRetry, pbRetry);
    const visible = (value: string) => root.container.queryAll(node => node.children.includes(value)).length > 0;
    const buttonNode = (label: string) => root.container.queryAll(node => node.props.accessibilityLabel === label)[0];
    try {
        const both = webSequenceV3(), base = { ...both.video[0], fadeIn: 0 };
        both.video = [
            { ...base, id: 'a', start: 0, in: 0, len: 30 },
            { ...base, id: 'b', start: 30, in: 60, len: 30 },
        ];
        await act(async () => root.render(<OpeningComparison api={{ request: jest.fn(), stream: jest.fn(), getBalance: jest.fn() }}
            uris={{ m: 'file:///m' }} both={both} shorter={both} first="A" second="B" onClose={jest.fn()} onApply={jest.fn()} />));
        await layoutCanvas();
        await act(async () => { mockFrames.get(pa as never)!(); mockFrames.get(pb as never)!(); });
        let activePlayer = pa;
        if (second) {
            await pressButton(t('bestCut.second'));
            await layoutCanvas();
            await act(async () => { mockFrames.get(pa2 as never)!(); mockFrames.get(pb2 as never)!(); });
            activePlayer = pa2;
        }
        const store = stores[stores.length - 1];
        await pressButton(t('editor.play'));
        await act(async () => jest.advanceTimersByTimeAsync(16));
        activePlayer.currentTime = 0.016;
        await pressButton(t('editor.pause'));
        if (when === 'during') {
            await act(async () => jest.advanceTimersByTimeAsync(10));
            await act(async () => activePlayer.emit('loading'));
            await act(async () => jest.advanceTimersByTimeAsync(30));
        } else {
            await act(async () => jest.advanceTimersByTimeAsync(40));
            await act(async () => activePlayer.emit('loading'));
        }
        // Checking clears after 40 ms verify; long pause (> 3 s) stays alive without false failure or stuck checkPosition.
        expect(visible(t('bestCut.checkPosition'))).toBe(false);
        await act(async () => jest.advanceTimersByTimeAsync(3500));
        expect(visible(t('bestCut.checkPosition'))).toBe(false);
        expect(visible(t('bestCut.pauseFailed'))).toBe(false);
        expect(visible(t('bestCut.secondPauseFailed'))).toBe(false);
        expect(visible(t('bestCut.secondUnavailable'))).toBe(false);
        expect(visible(t('editor.previewunavailable'))).toBe(false);
        // Play and Replay remain usable; Second / Apply Second stay gated with accessible guidance; audio stays muted.
        expect(buttonNode(t('editor.play')).props.accessibilityState.disabled).toBe(false);
        expect(buttonNode(t('bestCut.replay')).props.accessibilityState.disabled).toBe(false);
        expect(buttonNode(t('bestCut.second')).props.accessibilityHint).toBe(t('bestCut.listen'));
        if (second) {
            expect(buttonNode(t('bestCut.applySecond')).props.accessibilityState.disabled).toBe(true);
            expect(buttonNode(t('bestCut.applySecond')).props.accessibilityHint).toBe(t('bestCut.listen'));
        }
        expect(activePlayer).toMatchObject({ muted: true, volume: 0, playing: false });
        // Resume while still loading: stays muted and unready, arms fresh bounded active timeout.
        const playsBefore = activePlayer.play.mock.calls.length;
        await pressButton(t('editor.play'));
        expect(activePlayer).toMatchObject({ muted: true, volume: 0, playing: false });
        expect(activePlayer.play).toHaveBeenCalledTimes(playsBefore);
        if (second) expect(buttonNode(t('bestCut.applySecond')).props.accessibilityState.disabled).toBe(true);
        if (recover) {
            await act(async () => jest.advanceTimersByTimeAsync(500));
            expect(activePlayer).toMatchObject({ muted: true, volume: 0, playing: false });
            await act(async () => activePlayer.emit('readyToPlay'));
            expect(activePlayer.play).toHaveBeenCalledTimes(playsBefore + 1);
            expect(activePlayer).toMatchObject({ muted: false, playing: true });
            // Preserved 16 ms fraction advances frame 0 -> 1 after remaining 18 ms (not full 34 ms).
            expect(store.get()).toBe(0);
            await act(async () => jest.advanceTimersByTimeAsync(17));
            expect(store.get()).toBe(0);
            await act(async () => jest.advanceTimersByTimeAsync(1));
            expect(store.get()).toBe(1);
        } else {
            await act(async () => jest.advanceTimersByTimeAsync(1500));
            expect(visible(t('bestCut.stillLoading'))).toBe(true);
            expect(activePlayer.play).toHaveBeenCalledTimes(playsBefore);
            await act(async () => jest.advanceTimersByTimeAsync(1500));
            expect(visible(t(second ? 'bestCut.secondUnavailable' : 'editor.previewunavailable'))).toBe(true);
            expect(activePlayer.play).toHaveBeenCalledTimes(playsBefore);
            // Retry recovers cleanly.
            expect(buttonNode(t('bestCut.retryPreview')).props.accessibilityState.disabled).toBe(false);
            await pressButton(t('bestCut.retryPreview'));
            await layoutCanvas();
            await act(async () => { mockFrames.get(paRetry as never)?.(); mockFrames.get(pbRetry as never)?.(); });
            expect(visible(t('bestCut.secondUnavailable'))).toBe(false);
            expect(visible(t('editor.previewunavailable'))).toBe(false);
        }
    } finally { spy.mockRestore(); mockQueue.length = 0; jest.useRealTimers(); }
});

test('Replay from start works on Second during paused established loading state (QA-13-01)', async () => {
    jest.useFakeTimers();
    const pa = fakePlayer(0), pb = fakePlayer(2), pa2 = fakePlayer(0), pb2 = fakePlayer(2), pa3 = fakePlayer(0), pb3 = fakePlayer(2);
    mockQueue.push(pa, pb, pa2, pb2, pa3, pb3);
    const buttonNode = (label: string) => root.container.queryAll(node => node.props.accessibilityLabel === label)[0];
    try {
        const both = webSequenceV3(), base = { ...both.video[0], fadeIn: 0 };
        both.video = [
            { ...base, id: 'a', start: 0, in: 0, len: 30 },
            { ...base, id: 'b', start: 30, in: 60, len: 30 },
        ];
        await act(async () => root.render(<OpeningComparison api={{ request: jest.fn(), stream: jest.fn(), getBalance: jest.fn() }}
            uris={{ m: 'file:///m' }} both={both} shorter={both} first="A" second="B" onClose={jest.fn()} onApply={jest.fn()} />));
        await layoutCanvas();
        await act(async () => { mockFrames.get(pa as never)!(); mockFrames.get(pb as never)!(); });
        await pressButton(t('bestCut.second'));
        await layoutCanvas();
        await act(async () => { mockFrames.get(pa2 as never)!(); mockFrames.get(pb2 as never)!(); });
        await pressButton(t('editor.play'));
        await act(async () => jest.advanceTimersByTimeAsync(16));
        pa2.currentTime = 0.016;
        await pressButton(t('editor.pause'));
        await act(async () => jest.advanceTimersByTimeAsync(40));
        await act(async () => pa2.emit('loading'));
        expect(buttonNode(t('bestCut.replay')).props.accessibilityState.disabled).toBe(false);
        await pressButton(t('bestCut.replay'));
        await layoutCanvas();
        // Fresh replay mounts new players (pa3/pb3) for Second and autoplays once ready.
        expect(mockFrames.has(pa3 as never)).toBe(true);
        await act(async () => { mockFrames.get(pa3 as never)!(); mockFrames.get(pb3 as never)!(); });
        expect(pa3.play).toHaveBeenCalledTimes(1);
    } finally { mockQueue.length = 0; jest.useRealTimers(); }
});

test.each([
    ['backward', 2.020, [2.020, 2.017, 2.014]],
    ['forward with headroom', 2.000, [2.000, 2.003, 2.006]],
])('incomplete-join resume rejects compounded ±4 ms drift relative to original pausedAt (%s) (QA-13-02)', async (_label, stopAt, seq) => {
    jest.useFakeTimers();
    const store = createFrameStore(60, true), view = preview(), ready = jest.fn(), fail = jest.fn();
    const player = fakePlayer(2);
    let reads: number[] = [];
    let current = 2;
    Object.defineProperty(player, 'currentTime', {
        configurable: true,
        get: () => (reads.length ? reads.shift()! : current),
        set: (value: number) => { current = value; },
    });
    mockQueue.push(player);
    try {
        const clip = { ...view.props.clip, start: 60, in: 60, len: 30 };
        const render = (playing: boolean) => root.render(<EditorMediaPreview {...view.props} playing={playing}
            standby={false} frameStore={store} clip={clip} onPreviewReady={ready} onPreviewError={fail} />);
        await act(async () => render(true));
        await act(async () => { mockFrames.get(player as never)!(); await jest.advanceTimersByTimeAsync(16); });
        expect(player.play).toHaveBeenCalledTimes(1);
        await act(async () => jest.advanceTimersByTimeAsync(16));
        current = stopAt;
        await act(async () => { store.comparison.pause(); render(false); });
        await act(async () => jest.advanceTimersByTimeAsync(40));
        expect(fail).not.toHaveBeenCalled();
        // valid() sees seq[0], sample sees seq[1], startPlayback final read sees seq[2] (> 4 ms from original pausedAt).
        reads = [...seq];
        store.comparison.held = false;
        await act(async () => render(true));
        expect(fail).toHaveBeenCalledTimes(1);
        expect(player.play).toHaveBeenCalledTimes(1);
        expect(player).toMatchObject({ muted: true, volume: 0, playing: false });
    } finally { mockQueue.length = 0; jest.useRealTimers(); }
});
