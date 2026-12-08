import { router } from 'expo-router';
import { Text, View } from 'react-native';

import { filesLabel, postByLabel, StatusPill } from '@/components/post-parts';
import { Body, Card, Heading, Notice, Screen, Tap } from '@/components/ui';
import { POST_STATUS } from '@/core/constants';
import { PLATFORM_LABELS, postsWaiting } from '@/core/messages';
import { listPosts, type Post } from '@/core/posts';
import { useLocal } from '@/state/use-local';
import { colors } from '@/theme/colors';

function PostRow({ post }: { post: Post }) {
  return (
    <Tap label={`Post: ${post.caption}`} onPress={() => router.push({ pathname: '/post/[id]', params: { id: post.id } })}>
      <Card>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
          <StatusPill status={post.status} />
          {post.post_by && post.status === POST_STATUS.waiting && (
            <Text style={{ color: colors.textMuted, fontSize: 16, fontWeight: '700' }}>By {postByLabel(post.post_by)}</Text>
          )}
        </View>
        <Text numberOfLines={2} style={{ color: colors.text, fontSize: 20, fontWeight: '600' }}>{post.caption || 'No caption'}</Text>
        <Body muted>{filesLabel(post)} · {post.platforms.map((platform) => PLATFORM_LABELS[platform]).join(', ')}</Body>
      </Card>
    </Tap>
  );
}

/** Post jobs from the marketing side: what to post, and what is done. */
export default function PostsScreen() {
  const posts = useLocal(listPosts, []);
  if (posts === undefined) return null;
  const waiting = posts.filter((post) => post.status === POST_STATUS.waiting);
  const done = posts.filter((post) => post.status !== POST_STATUS.waiting);

  return (
    <Screen>
      {posts.length === 0 && <Body muted>No posts yet. When the marketing team sends one, it shows up here.</Body>}
      {waiting.length > 0 && <Notice tone="notice">{postsWaiting(waiting.length)}</Notice>}
      {waiting.map((post) => <PostRow key={post.id} post={post} />)}
      {done.length > 0 && (
        <View style={{ gap: 12 }}>
          <Heading>Done</Heading>
          {done.map((post) => <PostRow key={post.id} post={post} />)}
        </View>
      )}
    </Screen>
  );
}
