// Simple Payment Gateway Integration

class PaymentGateway {
    constructor() {
        this.init();
    }

    init() {
        // Listen for payment messages from popup
        window.addEventListener('message', (event) => {
            this.handlePaymentResponse(event.data);
        });
    }

    // Initialize payment for a booking
    async initPayment(bookingData) {
        try {
            const user = JSON.parse(localStorage.getItem('user'));
            if (!user) {
                alert('Please login to proceed with payment');
                return false;
            }

            console.log('Initializing payment for booking:', bookingData);

            // Make sure all required fields are present
            if (!bookingData.id || !bookingData.total_amount) {
                console.error('Missing required booking data:', bookingData);
                alert('Missing required booking information. Please try again.');
                return false;
            }

            const paymentData = {
                booking_id: bookingData.id,
                amount: bookingData.total_amount,
                customer_name: user.name || 'Guest User',
                customer_email: user.email || 'guest@example.com',
                customer_phone: user.phone || '01700000000'
            };
            
            console.log('Payment data being sent:', paymentData);

            try {
                const response = await fetch('/api/payment/init', {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json'
                    },
                    body: JSON.stringify(paymentData)
                });

                if (!response.ok) {
                    const errorText = await response.text();
                    console.error('Server returned error status:', response.status, errorText);
                    alert(`Payment initialization failed: Server returned ${response.status}`);
                    return false;
                }

                const result = await response.json();
                console.log('Payment initialization response:', result);
                
                if (result.success) {
                    // Open payment gateway in new window
                    const paymentWindow = window.open(result.gateway_url, 'payment', 'width=600,height=700,scrollbars=yes,resizable=yes');
                    
                    // Check if window was blocked
                    if (!paymentWindow) {
                        alert('Please allow popups for this site to proceed with payment');
                        return false;
                    }
                    
                    return true;
                } else {
                    const errorMessage = result.error || 'Failed to initialize payment';
                    console.error('Payment initialization failed:', errorMessage);
                    alert(`Payment initialization failed: ${errorMessage}`);
                    return false;
                }
            } catch (error) {
                console.error('Error during payment initialization fetch:', error);
                alert('Payment initialization failed: Network error');
                return false;
            }
        } catch (error) {
            console.error('Payment initialization error:', error);
            alert(`Payment initialization failed: ${error.message || 'Unknown error'}`);
            return false;
        }
    }

    // Handle payment response
    handlePaymentResponse(data) {
        console.log('Received payment response:', data);
        
        if (data && data.status) {
            if (data.status === 'VALID') {
                this.handlePaymentSuccess(data);
            } else if (data.status === 'FAILED') {
                this.handlePaymentFailure(data);
            } else if (data.status === 'CANCELLED') {
                this.handlePaymentCancel(data);
            }
        }
    }

    // Handle successful payment
    async handlePaymentSuccess(paymentData) {
        try {
            const response = await fetch('/api/payment/validate', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify(paymentData)
            });

            const result = await response.json();
            
            if (result.success && result.status === 'completed') {
                alert('Payment successful! Your booking has been confirmed.');
                // Refresh booking list or redirect
                this.refreshBookings();
            } else {
                alert('Payment validation failed');
            }
        } catch (error) {
            console.error('Payment validation error:', error);
            alert('Payment validation failed');
        }
    }

    // Handle failed payment
    handlePaymentFailure(paymentData) {
        alert('Payment failed. Please try again.');
        console.log('Payment failed:', paymentData);
    }

    // Handle cancelled payment
    handlePaymentCancel(paymentData) {
        alert('Payment was cancelled.');
        console.log('Payment cancelled:', paymentData);
    }

    // Refresh bookings after payment
    refreshBookings() {
        // Trigger booking list refresh if on admin panel
        if (typeof loadBookings === 'function') {
            loadBookings();
        }
        
        // Close booking modal if open
        const bookingModal = document.getElementById('bookingModal');
        if (bookingModal) {
            bookingModal.style.display = 'none';
        }
        
        // Refresh the page to show updated booking status
        setTimeout(() => {
            window.location.reload();
        }, 1000);
    }

    // Get payment status for a booking
    async getPaymentStatus(bookingId) {
        try {
            const response = await fetch(`/api/bookings/${bookingId}`);
            const booking = await response.json();
            return booking.payment_status || 'pending';
        } catch (error) {
            console.error('Error getting payment status:', error);
            return 'unknown';
        }
    }

    // Format amount for display
    formatAmount(amount) {
        return new Intl.NumberFormat('en-BD', {
            style: 'currency',
            currency: 'BDT'
        }).format(amount);
    }
}

// Initialize payment gateway
const paymentGateway = new PaymentGateway();

// Export for use in other files
window.paymentGateway = paymentGateway;