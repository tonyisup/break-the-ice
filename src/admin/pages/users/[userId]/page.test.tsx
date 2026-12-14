import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import UserDetailsPage from './page';
import { useQuery, useMutation } from 'convex/react';

// Mocks
vi.mock('convex/react', () => ({
  useQuery: vi.fn(),
  useMutation: vi.fn(),
}));

vi.mock('react-router-dom', () => ({
  useParams: () => ({ userId: 'user123' }),
  Link: ({ children, to }: any) => <a href={to}>{children}</a>,
}));

// Mock API structure
vi.mock('@convex/_generated/api', () => ({
  api: {
    admin: {
      users: {
        getUser: 'getUser',
        getUserCredits: 'getUserCredits',
        getUserStyles: 'getUserStyles',
        getUserTones: 'getUserTones',
        getUserQuestions: 'getUserQuestions',
        updateUser: 'updateUser',
      },
      credits: {
        grantPurchase: 'grantPurchase',
      },
    },
  },
}));

describe('UserDetailsPage', () => {
  const mockUser = {
    _id: 'user123',
    _creationTime: Date.now(),
    name: 'Test User',
    email: 'test@example.com',
    isAdmin: false,
    subscriptionTier: 'free',
    newsletterSubscriptionStatus: 'subscribed',
    aiUsage: { count: 5, cycleStart: Date.now() },
    aiCredits: 12,
  };

  const mockUserCredits = {
    balance: 12,
    purchases: [
      {
        _id: 'p1',
        status: 'paid',
        credits: 25,
        creditsApplied: 25,
        amountCharged: 499,
        currency: 'usd',
        stripeSessionId: 'cs_test_123',
        createdAt: Date.now(),
      },
    ],
    ledger: [
      {
        _id: 'l1',
        delta: 25,
        reason: 'purchase',
        createdAt: Date.now(),
      },
    ],
  };

  const mockStyles = [
    { _id: 'us1', styleId: 's1', status: 'preferred', updatedAt: Date.now(), style: { name: 'Funny', icon: '😂' } }
  ];

  const mockTones = [
    { _id: 'ut1', toneId: 't1', status: 'hidden', updatedAt: Date.now(), tone: { name: 'Serious', icon: '😐' } }
  ];

  const mockQuestions = [
    {
      _id: 'uq1',
      questionId: 'q1',
      status: 'liked',
      updatedAt: Date.now(),
      seenCount: 2,
      question: { text: 'How are you?' }
    }
  ];

  beforeEach(() => {
    vi.clearAllMocks();
    (useQuery as any).mockImplementation((queryFn: any) => {
      if (queryFn === 'getUser') return mockUser;
      if (queryFn === 'getUserCredits') return mockUserCredits;
      if (queryFn === 'getUserStyles') return mockStyles;
      if (queryFn === 'getUserTones') return mockTones;
      if (queryFn === 'getUserQuestions') return mockQuestions;
      return undefined;
    });
    (useMutation as any).mockReturnValue(vi.fn());
  });

  it('renders user details correctly', () => {
    render(<UserDetailsPage />);
    expect(screen.getByText('Test User')).toBeInTheDocument();
    expect(screen.getByText('test@example.com')).toBeInTheDocument();
    expect(screen.getByText(/user123/)).toBeInTheDocument();
  });

  it('renders tabs and content', async () => {
    render(<UserDetailsPage />);

    // Overview tab is default
    expect(screen.getByText('User Information')).toBeInTheDocument();
  });

  it('updates user settings', async () => {
    const updateUserMock = vi.fn().mockResolvedValue(null);
    (useMutation as any).mockImplementation((mutationFn: any) => {
      if (mutationFn === 'updateUser') return updateUserMock;
      return vi.fn();
    });

    render(<UserDetailsPage />);

    // Change AI usage and AI credits
    const usageInput = screen.getByLabelText('AI Usage Count');
    fireEvent.change(usageInput, { target: { value: '10' } });

    const creditsInput = screen.getByLabelText('AI Credits');
    fireEvent.change(creditsInput, { target: { value: '20' } });

    // Click Save
    const saveButton = screen.getByText('Save Changes');
    fireEvent.click(saveButton);

    await waitFor(() => {
      expect(updateUserMock).toHaveBeenCalledWith({
        userId: 'user123',
        aiUsageCount: 10,
        aiCredits: 20,
        newsletterSubscriptionStatus: 'subscribed'
      });
    });
  });

  // Value: protects=the user form asks before re-subscribing someone who opted out;
  // fails_when=the confirm or confirmSubscribe is dropped; why_new=only the newsletter page covered it;
  // seam=none; no_claim=none beyond protects.
  it('only re-subscribes someone who opted out after confirmation', async () => {
    const updateUserMock = vi.fn().mockResolvedValue(null);
    const leftUser = { ...mockUser, newsletterSubscriptionStatus: 'unsubscribed' };
    (useQuery as any).mockImplementation((queryFn: any) => {
      if (queryFn === 'getUser') return leftUser;
      if (queryFn === 'getUserCredits') return mockUserCredits;
      if (queryFn === 'getUserStyles') return mockStyles;
      if (queryFn === 'getUserTones') return mockTones;
      if (queryFn === 'getUserQuestions') return mockQuestions;
      return undefined;
    });
    (useMutation as any).mockImplementation((mutationFn: any) =>
      mutationFn === 'updateUser' ? updateUserMock : vi.fn(),
    );
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);

    render(<UserDetailsPage />);
    fireEvent.click(screen.getByRole('switch'));
    fireEvent.click(screen.getByText('Save Changes'));
    expect(updateUserMock).not.toHaveBeenCalled();

    confirm.mockReturnValue(true);
    fireEvent.click(screen.getByText('Save Changes'));
    await waitFor(() => {
      expect(updateUserMock).toHaveBeenCalledWith({
        userId: 'user123',
        aiUsageCount: 5,
        aiCredits: 12,
        newsletterSubscriptionStatus: 'subscribed',
        confirmSubscribe: true,
      });
    });
    confirm.mockRestore();
  });
});
