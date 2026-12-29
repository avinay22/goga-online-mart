import { useState } from 'react';
import { Linking, Pressable, Text, TextInput, View } from 'react-native';
import * as api from './api';

const business = (process.env.EXPO_PUBLIC_NIJOMART_WHATSAPP ?? '').replace(/\D/g, '');
const box = { borderWidth: 1, borderColor: '#DCE3D8', borderRadius: 12, padding: 12, minHeight: 48 };

function Action({ title, onPress, disabled }: { title: string; onPress: () => void; disabled?: boolean }) {
  return (
    <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress} style={[box, { alignItems: 'center', opacity: disabled ? 0.5 : 1 }]}>
      <Text>{title}</Text>
    </Pressable>
  );
}

export default function Recover() {
  const [open, setOpen] = useState(false);
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [token, setToken] = useState('');
  const [password, setPassword] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  async function run(work: () => Promise<void>) {
    setBusy(true);
    setNote('');
    try {
      await work();
    } catch (e) {
      setNote(e instanceof Error ? e.message : 'Something went wrong. Try again.');
    } finally {
      setBusy(false);
    }
  }
  if (!open) return <Action title="Forgot password?" onPress={() => setOpen(true)} />;
  return (
    <View style={{ gap: 10 }}>
      <TextInput accessibilityLabel="Registered mobile number" placeholder="Registered mobile number" keyboardType="number-pad" maxLength={10} value={phone} onChangeText={(v) => { setPhone(v); setCode(''); }} style={box} />
      <Action
        title="Get recovery code"
        disabled={busy || !/^[6-9]\d{9}$/.test(phone)}
        onPress={() => void run(async () => setCode((await api.recoveryCode(phone)).code))}
      />
      {!!code && <Text selectable>Send this code to the NijoMart team on WhatsApp: {code}</Text>}
      {!!code && !!business && (
        <Action
          title="Open WhatsApp"
          onPress={() => void run(async () => { await Linking.openURL(`https://wa.me/${business}?text=${encodeURIComponent('NIJO DRIVER RECOVERY ' + code)}`); })}
        />
      )}
      <TextInput accessibilityLabel="Reset token" placeholder="Reset token from the team" autoCapitalize="none" autoCorrect={false} secureTextEntry value={token} onChangeText={setToken} style={box} />
      <TextInput accessibilityLabel="New password" placeholder="New password (8 or more characters)" secureTextEntry autoCapitalize="none" maxLength={128} value={password} onChangeText={setPassword} style={box} />
      <Action
        title="Set new password"
        disabled={busy || token.trim().length !== 43 || password.length < 8}
        onPress={() => void run(async () => {
          await api.resetPassword(token.trim(), password);
          setToken('');
          setPassword('');
          setCode('');
          setNote('Password updated. Sign in with your new password.');
        })}
      />
      {!!note && <Text accessibilityRole="alert">{note}</Text>}
      <Action title="Close" onPress={() => setOpen(false)} />
    </View>
  );
}
