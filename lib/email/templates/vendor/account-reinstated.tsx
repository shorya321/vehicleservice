import { Text } from '@react-email/components';
import * as React from 'react';
import EmailLayout from '../base/layout';
import Button from '../base/button';
import InfoBox from '../../components/info-box';
import { emailStyles } from '../../styles/constants';

interface VendorAccountReinstatedEmailProps {
  name: string;
  note?: string | null;
  dashboardUrl: string;
}

export const VendorAccountReinstatedEmail = ({
  name,
  note,
  dashboardUrl,
}: VendorAccountReinstatedEmailProps) => {
  return (
    <EmailLayout
      preview="Your vendor account is active again - Infinia Transfers"
      heading="Vendor Account Reinstated"
      eyebrow="Account update"
    >
      <Text style={emailStyles.text}>Hi {name},</Text>

      <InfoBox type="success">
        Your vendor account is active again. You can receive and accept bookings as before.
      </InfoBox>

      {note && <InfoBox type="message">{note}</InfoBox>}

      <Button href={dashboardUrl}>Go to Vendor Dashboard</Button>

      <Text style={emailStyles.text}>
        Best regards,
        <br />
        The Infinia Transfers Team
      </Text>
    </EmailLayout>
  );
};

export default VendorAccountReinstatedEmail;
