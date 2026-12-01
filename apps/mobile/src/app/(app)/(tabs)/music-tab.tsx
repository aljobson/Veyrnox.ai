import AudioHub from '../audio';

// The Music tab of the shared menu (ADR-0380 phase 7): the Audio hub inside the tab bar. The layout declares it only while
// the switch is on; undeclared, the router opens Home instead.
export default function MusicTab() {
    return <AudioHub reloadOnFocus />;
}
