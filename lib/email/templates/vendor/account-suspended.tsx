import { Text } from '@react-email/components';
import * as React from 'react';
import EmailLayout from '../base/layout';
import Button from '../base/button';
import InfoBox from '../../components/info-box';
import SectionLabel from '../../components/section-label';
import { emailStyles } from '../../styles/constants';

interface VendorAccountSuspendedEmailProps {
  name: string;
  reason: string;
  /** The vendor's business profile, where documents are updated. */
  profileUrl: string;
}

export const VendorAccountSuspendedEmail = ({
  name,
  reason,
  profileUrl,
}: VendorAccountSuspendedEmailProps) => {
  return (
    <EmailLayout
      preview="Your vendor account is suspended - Infinia Transfers"
      heading="Vendor Account Suspended"
      eyebrow="Account update"
      tone="danger"
    >
      <Text style={emailStyles.text}>Hi {name},</Text>

      <InfoBox type="error">
        Your vendor account is suspended. You will not receive or accept new bookings until it is
        reinstated.
      </InfoBox>

      <SectionLabel>Reason</SectionLabel>

      <InfoBox type="message">{reason}</InfoBox>

      <SectionLabel>What still works</SectionLabel>

      <Text style={emailStyles.text}>
        You can still sign in, see your bookings and history, manage your existing offline bookings,
        and update your vehicles, drivers, business profile and documents.
      </Text>

      <Text style={emailStyles.text}>
        If the reason is about your documents, update them on your business profile and reply to this
        email so we can review them.
      </Text>

      <Button href={profileUrl}>Open Business Profile</Button>

      <Text style={emailStyles.text}>
        Best regards,
        <br />
        The Infinia Transfers Team
      </Text>
    </EmailLayout>
  );
};

export default VendorAccountSuspendedEmail;
