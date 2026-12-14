import { router } from 'expo-router';
import { Text, View } from 'react-native';

import { BigButton } from '@/components/big-button';
import { dueLabel, filesLabel, StatusPill } from '@/components/task-parts';
import { Body, Card, Heading, Screen, Tap } from '@/components/ui';
import { TASK_STATUS } from '@/core/constants';
import { listTasks, type Task } from '@/core/tasks';
import { useLocal } from '@/state/use-local';
import { colors } from '@/theme/colors';

function TaskRow({ task }: { task: Task }) {
  const details = [task.type_name, filesLabel(task), task.own ? 'Yours' : ''].filter(Boolean).join(' · ');
  return (
    <Tap label={`Task: ${task.title}`} onPress={() => router.push({ pathname: '/task/[id]', params: { id: task.id } })}>
      <Card>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
          <StatusPill status={task.status} />
          {task.post_by && task.status === TASK_STATUS.waiting && (
            <Text style={{ color: colors.textMuted, fontSize: 16, fontWeight: '700' }}>Due {dueLabel(task.post_by)}</Text>
          )}
        </View>
        <Text numberOfLines={2} style={{ color: colors.text, fontSize: 20, fontWeight: '600' }}>{task.title}</Text>
        <Body muted>{details}</Body>
      </Card>
    </Tap>
  );
}

/** Everything on Cody's list: tasks from the back office and the ones he made himself. */
export default function TasksScreen() {
  const tasks = useLocal(listTasks, []);
  if (tasks === undefined) return null;
  const waiting = tasks.filter((task) => task.status === TASK_STATUS.waiting);
  const answered = tasks.filter((task) => task.status !== TASK_STATUS.waiting);

  return (
    <Screen>
      <BigButton label="New Task" color={colors.brand} onPress={() => router.push('/task/new')} size="regular" />
      {waiting.length === 0 && <Body muted>Nothing to do right now.</Body>}
      {waiting.map((task) => <TaskRow key={task.id} task={task} />)}
      {answered.length > 0 && (
        <View style={{ gap: 12 }}>
          <Heading>Finished</Heading>
          {answered.map((task) => <TaskRow key={task.id} task={task} />)}
        </View>
      )}
    </Screen>
  );
}
