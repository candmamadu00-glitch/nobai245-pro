import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

interface RentalProgressBarProps {
  status: string;
}

const STEPS = [
  { key: 'DEAL', label: 'Acordo' },
  { key: 'PAY', label: 'Garantia' },
  { key: 'PICKUP', label: 'Retirada' },
  { key: 'DONE', label: 'Concluído' },
];

function getActiveStep(status: string): number {
  const s = String(status || '').toUpperCase();
  if (s === 'COMPLETED') return 4;
  if (s === 'IN_PROGRESS') return 3;
  if (s === 'CONFIRMED' || s === 'ACCEPTED') return 2;
  if (s === 'AWAITING_PAYMENT') return 1;
  return 0;
}

export function RentalProgressBar({ status }: RentalProgressBarProps) {
  const s = String(status || '').toUpperCase();
  if (['CANCELLED', 'DECLINED', 'EXPIRED'].includes(s)) return null;

  const isDisputed = s === 'DISPUTED';
  const activeStep = getActiveStep(s);

  return (
    <View style={st.wrap}>
      <View style={st.row}>
        {STEPS.map((step, idx) => {
          const done = !isDisputed && idx < activeStep;
          const current = !isDisputed && idx === activeStep;
          return (
            <React.Fragment key={step.key}>
              <View style={st.stepCol}>
                <View
                  style={[
                    st.dot,
                    done && st.dotDone,
                    current && st.dotCurrent,
                    isDisputed && st.dotDisputed,
                  ]}
                >
                  {done ? (
                    <Ionicons name="checkmark" size={11} color="#FFFFFF" />
                  ) : (
                    <Text style={[st.dotText, (current || done) && { color: '#FFFFFF' }]}>
                      {idx + 1}
                    </Text>
                  )}
                </View>
                <Text
                  style={[
                    st.label,
                    done && st.labelDone,
                    current && st.labelCurrent,
                    isDisputed && { color: '#FDE68A' },
                  ]}
                  numberOfLines={1}
                >
                  {step.label}
                </Text>
              </View>
              {idx < STEPS.length - 1 && (
                <View style={[st.line, idx < activeStep && !isDisputed && st.lineDone]} />
              )}
            </React.Fragment>
          );
        })}
      </View>
      {isDisputed && (
        <View style={st.disputeNote}>
          <Ionicons name="alert-circle" size={13} color="#FBBF24" />
          <Text style={st.disputeText}>Em revisão pelo suporte Nô Bai 245</Text>
        </View>
      )}
    </View>
  );
}

const st = StyleSheet.create({
  wrap: {
    backgroundColor: '#0B1220',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.2)',
    paddingVertical: 10,
    paddingHorizontal: 10,
    marginVertical: 8,
  },
  row: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between' },
  stepCol: { alignItems: 'center', width: 60 },
  dot: {
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: '#1E293B',
    alignItems: 'center',
    justifyContent: 'center',
  },
  dotDone: { backgroundColor: '#00A87E' },
  dotCurrent: { backgroundColor: '#162238', borderWidth: 1.5, borderColor: '#EAB308' },
  dotDisputed: { backgroundColor: '#F59E0B' },
  dotText: { fontSize: 10, fontWeight: '700', color: '#CBD5E1' },
  label: { marginTop: 4, fontSize: 10, fontWeight: '600', color: '#94A3B8' },
  labelDone: { color: '#34D399' },
  labelCurrent: { color: '#FACC15', fontWeight: '800' },
  line: { flex: 1, height: 2, backgroundColor: 'rgba(148, 163, 184, 0.28)', marginTop: 9, marginHorizontal: -6 },
  lineDone: { backgroundColor: '#00A87E' },
  disputeNote: {
    marginTop: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    backgroundColor: '#241D0F',
    borderWidth: 1,
    borderColor: 'rgba(234, 179, 8, 0.45)',
    borderRadius: 8,
    paddingVertical: 5,
    paddingHorizontal: 8,
  },
  disputeText: { fontSize: 11, fontWeight: '700', color: '#FDE68A' },
});
