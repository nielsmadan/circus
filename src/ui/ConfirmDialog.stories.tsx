import { fn } from 'storybook/test';
import preview from '../../.storybook/preview';
import { bulkConfirmText } from '../inbox/messages';
import { ConfirmDialog } from './ConfirmDialog';

const meta = preview.meta({
  title: 'Components/ConfirmDialog',
  component: ConfirmDialog,
  args: { ...bulkConfirmText('archive', 2), onConfirm: fn(), onClose: fn() },
});

export const Archive = meta.story();

export const Harvest = meta.story({ args: bulkConfirmText('harvest', 2) });

export const Delete = meta.story({ args: bulkConfirmText('delete', 3) });
