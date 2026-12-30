import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import CRM from './CRM';
import { useCrmStore } from '../../store/crm.store';

const fetchAll = vi.fn(async () => undefined);
const addContact = vi.fn();
const addDeal = vi.fn();
const addActivity = vi.fn(async () => undefined);
const loadActivities = vi.fn(async () => undefined);
const moveDeal = vi.fn(async () => undefined);

const contact = { id: 'c1', name: 'Ann Alvarez', email: 'ann@acme.com', status: 'customer', tags: [], avatarColor: '#3B82F6', createdAt: new Date() };

function setStore(over: Record<string, unknown> = {}) {
  useCrmStore.setState({
    companies: [], contacts: [], deals: [], activities: [], filters: { searchQuery: '' },
    selectedContactId: null, isLoading: false, error: null,
    fetchAll, addContact, addDeal, addActivity, loadActivities, moveDeal,
    ...over,
  } as never);
}

beforeEach(() => {
  vi.clearAllMocks();
  setStore();
});

describe('CRM page', () => {
  it('loads data on open and shows an honest empty state, not sample data', () => {
    render(<CRM />);
    expect(fetchAll).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/No contacts yet/)).toBeTruthy();
    expect(screen.queryByText(/sample data/i)).toBeNull();
    expect(screen.queryByText('TechVentures Inc.')).toBeNull();
  });

  it('shows the error when loading fails, instead of falling back to pretend data', () => {
    setStore({ error: 'Network down' });
    render(<CRM />);
    expect(screen.getByRole('alert').textContent).toBe('Network down');
  });

  it('adds a contact through the dialog', async () => {
    addContact.mockResolvedValue({ ...contact, name: 'New Person' });
    render(<CRM />);
    fireEvent.click(screen.getByText('Add Contact'));
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'New Person' } });
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'new@acme.com' } });
    fireEvent.change(screen.getByLabelText('Company'), { target: { value: 'Acme' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add contact' }));
    await waitFor(() => expect(addContact).toHaveBeenCalledWith(expect.objectContaining({ name: 'New Person', email: 'new@acme.com', companyName: 'Acme' })));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Add contact' })).toBeNull());
  });

  it('keeps the dialog open and shows the reason when the server rejects the contact', async () => {
    addContact.mockImplementation(async () => {
      useCrmStore.setState({ error: 'Validation failed' } as never);
      return null;
    });
    render(<CRM />);
    fireEvent.click(screen.getByText('Add Contact'));
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'X' } });
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'bad' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add contact' }));
    expect((await screen.findAllByText('Validation failed')).length).toBeGreaterThan(0);
    expect(screen.getByRole('dialog', { name: 'Add contact' })).toBeTruthy();
  });

  it('does not let the dialog submit without a name and an email', () => {
    render(<CRM />);
    fireEvent.click(screen.getByText('Add Contact'));
    expect((screen.getByRole('button', { name: 'Add contact' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('opens a contact, loads its timeline and adds a note', () => {
    setStore({ contacts: [contact] });
    render(<CRM />);
    fireEvent.click(screen.getByText('Ann Alvarez'));
    expect(loadActivities).toHaveBeenCalledWith('c1');
    fireEvent.change(screen.getByPlaceholderText(/Log a call, note/), { target: { value: 'Called, wants a quote' } });
    fireEvent.keyDown(screen.getByPlaceholderText(/Log a call, note/), { key: 'Enter' });
    expect(addActivity).toHaveBeenCalledWith('c1', 'Called, wants a quote');
  });

  it('adds a deal for an existing contact, with the value converted to cents', async () => {
    setStore({ contacts: [contact] });
    addDeal.mockResolvedValue({ id: 'd1' });
    render(<CRM />);
    fireEvent.click(screen.getByText('Add Deal'));
    fireEvent.change(screen.getByLabelText('Deal title'), { target: { value: 'Annual contract' } });
    fireEvent.change(screen.getByLabelText('Value in dollars'), { target: { value: '1250.50' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add deal' }));
    await waitFor(() => expect(addDeal).toHaveBeenCalledWith({ title: 'Annual contract', contactId: 'c1', valueCents: 125050 }));
  });

  it('refuses an invalid deal value and explains that a contact is needed first', () => {
    setStore({ contacts: [contact] });
    const { unmount } = render(<CRM />);
    fireEvent.click(screen.getByText('Add Deal'));
    fireEvent.change(screen.getByLabelText('Deal title'), { target: { value: 'Deal' } });
    fireEvent.change(screen.getByLabelText('Value in dollars'), { target: { value: 'lots' } });
    expect((screen.getByRole('button', { name: 'Add deal' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(/between 0 and 20,000,000/)).toBeTruthy();
    unmount();

    setStore({ contacts: [] });
    render(<CRM />);
    fireEvent.click(screen.getByText('Add Deal'));
    expect(screen.getByText(/Add a contact first/)).toBeTruthy();
  });
});
