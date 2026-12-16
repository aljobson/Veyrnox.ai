export function pendingSchedule(post) {
    return post.status === 'scheduled' && Array.isArray(post.targets) && post.targets.length > 0
        && post.targets.every(target => target.publish_status === 'pending');
}

export async function cancelCandidate(view, post, valid) {
    if (!valid() || !pendingSchedule(post)) throw new Error('unavailable');
    const identity = await view.client.bootstrap();
    if (!valid() || identity.brand !== view.brand || identity.role !== view.role) throw new Error('brand_changed');
    const time = Date.parse(post.scheduled_at);
    const page = await view.client.list({ from: new Date(time).toISOString(), to: new Date(time + 1).toISOString(), status: 'scheduled' }, valid);
    const row = page.posts.find(item => item.id === post.id && item.scheduled_at === post.scheduled_at && item.status === 'scheduled');
    if (!valid() || page.readOnly || !view.client.rowAllowed(row, 'cancel')) throw new Error('unavailable');
    return row;
}
