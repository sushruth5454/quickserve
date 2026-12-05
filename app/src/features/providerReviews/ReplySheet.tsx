import { useEffect, useState } from 'react';
import { BottomSheet, Button, InlineAlert, TextArea } from '../../components/ui';
import { REPLY_MAX_LENGTH, validateReply } from './model';

export function ReplySheet({
  visible,
  initial,
  saving,
  error,
  onClose,
  onSubmit,
}: {
  visible: boolean;
  initial: string;
  saving: boolean;
  error: string | null;
  onClose: () => void;
  onSubmit: (text: string) => void;
}) {
  const [text, setText] = useState(initial);
  const [touched, setTouched] = useState(false);

  useEffect(() => {
    if (visible) {
      setText(initial);
      setTouched(false);
    }
  }, [visible, initial]);

  const problem = touched ? validateReply(text) : null;
  const submit = () => {
    setTouched(true);
    if (validateReply(text)) return;
    onSubmit(text.trim());
  };

  return (
    <BottomSheet
      visible={visible}
      onClose={onClose}
      title={initial ? 'Edit your reply' : 'Reply to review'}
      subtitle="Your reply is public and shown under the review."
      footer={<Button title={initial ? 'Save reply' : 'Send reply'} onPress={submit} loading={saving} />}
    >
      <TextArea
        label="Your reply"
        value={text}
        onChangeText={setText}
        maxLength={REPLY_MAX_LENGTH}
        numberOfLines={5}
        error={problem ?? undefined}
        accessibilityLabel="Your reply"
      />
      <InlineAlert message={error} />
    </BottomSheet>
  );
}
