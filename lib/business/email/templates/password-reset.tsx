import { Text } from '@react-email/components';
import * as React from 'react';
import EmailLayout from './base/layout';
import Button from './base/button';
import InfoBox from '../components/info-box';
import List from '../components/list';
import DetailsSection from '../components/details-section';
import DetailRow from '../components/detail-row';
import SectionLabel from '../components/section-label';
import { emailStyles } from '../styles/constants';
import { getBusinessBrand } from '../brand';

export interface BusinessPasswordResetEmailProps {
  /** Null when the person has no name on file. */
  name: string | null;
  resetUrl: string;
}

/** Password reset requested on a tenant's own custom domain. */
export const BusinessPasswordResetEmail = ({ name, resetUrl }: BusinessPasswordResetEmailProps) => {
  const brand = getBusinessBrand();

  return (
    <EmailLayout
      preview={`Reset your ${brand.name} password`}
      heading="Reset Your Password"
      eyebrow="Password reset"
    >
      <Text style={emailStyles.text}>{name ? `Hi ${name},` : 'Hello,'}</Text>

      <InfoBox type="info" title="Password Reset Requested">
        {`We received a request to reset the password for your ${brand.name} account. Follow the steps below to set a new password.`}
      </InfoBox>

      <SectionLabel>How to reset your password:</SectionLabel>

      <List
        ordered
        items={[
          'Click the reset button below',
          'Set your new password',
          'Log back in with your new password',
        ]}
      />

      <Button href={resetUrl}>Reset Password</Button>

      <DetailsSection>
        <DetailRow label="Link expires">1 hour from the time of this email</DetailRow>
        <DetailRow label="Reset URL">
          <a href={resetUrl} style={{ ...emailStyles.link, wordBreak: 'break-all' }}>
            {resetUrl}
          </a>
        </DetailRow>
      </DetailsSection>

      <InfoBox type="warning" title="Security Notice">
        {"If you didn't request a password reset, please ignore this email. Your password will remain unchanged."}
      </InfoBox>

      <Text style={emailStyles.text}>
        Best regards,
        <br />
        The {brand.name} Team
      </Text>
    </EmailLayout>
  );
};

export default BusinessPasswordResetEmail;
