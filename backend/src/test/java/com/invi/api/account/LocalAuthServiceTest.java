package com.invi.api.account;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.*;

import com.invi.api.common.ConflictException;
import com.invi.api.common.TooManyRequestsException;
import java.time.Clock;
import java.time.Duration;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.web.server.ResponseStatusException;

class LocalAuthServiceTest {
    private final MemberRepository repository = mock(MemberRepository.class);
    private final JwtService jwt = mock(JwtService.class);
    private final BCryptPasswordEncoder encoder = new BCryptPasswordEncoder();
    private final AuthRateLimiter limiter = new AuthRateLimiter(new AuthRateLimitProperties(
            true, 10, 30, 50, Duration.ofMinutes(10), 10, 100, Duration.ofHours(1), 1000), Clock.systemUTC());
    private LocalAuthService service;

    @BeforeEach
    void setUp() {
        service = new LocalAuthService(repository, encoder, jwt, limiter);
    }

    @Test
    void registerNormalizesEmailAndHashesPassword() {
        when(repository.findByProviderAndProviderId(AuthProvider.LOCAL, "user@example.com")).thenReturn(Optional.empty());
        when(repository.saveAndFlush(any())).thenAnswer(invocation -> {
            Member member = invocation.getArgument(0);
            assertThat(member.getEmail()).isEqualTo("user@example.com");
            assertThat(member.getName()).isEqualTo("User");
            assertThat(member.getPasswordHash()).isNotEqualTo("password123");
            assertThat(encoder.matches("password123", member.getPasswordHash())).isTrue();
            return member;
        });
        service.register(new LocalAuthController.RegisterRequest(" USER@example.com ", "password123", " User ", true));
        verify(repository).saveAndFlush(any());
    }

    @Test
    void duplicateEmailIsRejected() {
        when(repository.findByProviderAndProviderId(AuthProvider.LOCAL, "user@example.com"))
                .thenReturn(Optional.of(Member.builder().build()));
        assertThatThrownBy(() -> service.register(new LocalAuthController.RegisterRequest("user@example.com", "password123", "User", true)))
                .isInstanceOf(ConflictException.class);
        verify(repository, never()).saveAndFlush(any());
    }

    @Test
    void unknownEmailStillRunsOneHashCheck() {
        BCryptPasswordEncoder spyEncoder = spy(new BCryptPasswordEncoder(4));
        LocalAuthService timed = new LocalAuthService(repository, spyEncoder, jwt, limiter);
        when(repository.findByProviderAndProviderId(AuthProvider.LOCAL, "nobody@example.com")).thenReturn(Optional.empty());
        Member social = Member.builder().build();
        when(repository.findByProviderAndProviderId(AuthProvider.LOCAL, "social@example.com")).thenReturn(Optional.of(social));

        assertThatThrownBy(() -> timed.login(new LocalAuthController.LoginRequest("nobody@example.com", "password123")))
                .isInstanceOf(ResponseStatusException.class);
        assertThatThrownBy(() -> timed.login(new LocalAuthController.LoginRequest("social@example.com", "password123")))
                .isInstanceOf(ResponseStatusException.class);
        verify(spyEncoder, times(2)).matches(eq("password123"), any());
        verify(jwt, never()).issue(any());
    }

    @Test
    void loginVerifiesPasswordAndIssuesToken() {
        Member member = Member.builder().passwordHash(encoder.encode("password123")).build();
        when(repository.findByProviderAndProviderId(AuthProvider.LOCAL, "user@example.com")).thenReturn(Optional.of(member));
        when(jwt.issue(member.getId())).thenReturn("token");
        assertThat(service.login(new LocalAuthController.LoginRequest("USER@example.com", "password123")).token()).isEqualTo("token");
    }

    @Test
    void wrongPasswordAndUnknownEmailAreRejected() {
        Member member = Member.builder().passwordHash(encoder.encode("password123")).build();
        when(repository.findByProviderAndProviderId(AuthProvider.LOCAL, "user@example.com")).thenReturn(Optional.of(member));
        assertThatThrownBy(() -> service.login(new LocalAuthController.LoginRequest("user@example.com", "incorrect")))
                .isInstanceOf(ResponseStatusException.class);
        when(repository.findByProviderAndProviderId(AuthProvider.LOCAL, "user@example.com")).thenReturn(Optional.empty());
        assertThatThrownBy(() -> service.login(new LocalAuthController.LoginRequest("user@example.com", "password123")))
                .isInstanceOf(ResponseStatusException.class);
        verify(jwt, never()).issue(any(UUID.class));
    }

    @Test
    void onlyWrongCredentialsStayCountedAgainstTheLoginLimit() {
        var request = new LocalAuthController.LoginRequest(" USER@example.com", "password123");
        Member member = Member.builder().passwordHash(encoder.encode("password123")).build();
        when(repository.findByProviderAndProviderId(AuthProvider.LOCAL, "user@example.com")).thenReturn(Optional.of(member));
        // Far more successes than any limit allows failures.
        for (int i = 0; i < 12; i++) service.login(request, "1.1.1.1");

        // Our own outage is not the visitor's mistake.
        when(repository.findByProviderAndProviderId(AuthProvider.LOCAL, "user@example.com"))
                .thenThrow(new IllegalStateException("database down"));
        for (int i = 0; i < 12; i++) {
            assertThatThrownBy(() -> service.login(request, "1.1.1.1")).isInstanceOf(IllegalStateException.class);
        }

        doReturn(Optional.of(member)).when(repository).findByProviderAndProviderId(AuthProvider.LOCAL, "user@example.com");
        var wrong = new LocalAuthController.LoginRequest("user@example.com", "incorrect");
        for (int i = 0; i < 10; i++) {
            assertThatThrownBy(() -> service.login(wrong, "1.1.1.1")).isInstanceOf(ResponseStatusException.class);
        }
        // Once blocked, even the right password waits, or guessing could go on.
        assertThatThrownBy(() -> service.login(request, "1.1.1.1")).isInstanceOf(TooManyRequestsException.class);
    }

    @Test
    void aSignupThatFailedOnOurSideIsNotCounted() {
        var request = new LocalAuthController.RegisterRequest("new@example.com", "password123", "User", true);
        when(repository.findByProviderAndProviderId(AuthProvider.LOCAL, "new@example.com"))
                .thenThrow(new IllegalStateException("database down"));
        for (int i = 0; i < 12; i++) {
            assertThatThrownBy(() -> service.register(request, "1.1.1.1")).isInstanceOf(IllegalStateException.class);
        }
    }

    @Test
    void successfulSignupsAreCounted() {
        when(repository.saveAndFlush(any())).thenAnswer(invocation -> invocation.getArgument(0));
        for (int i = 0; i < 10; i++) {
            service.register(new LocalAuthController.RegisterRequest("new" + i + "@example.com", "password123", "User", true), "1.1.1.1");
        }
        assertThatThrownBy(() -> service.register(
                new LocalAuthController.RegisterRequest("last@example.com", "password123", "User", true), "1.1.1.1"))
                .isInstanceOf(TooManyRequestsException.class);
    }

    @Test
    void oversizedUtf8PasswordIsRejectedBeforeHashing() {
        assertThatThrownBy(() -> service.register(new LocalAuthController.RegisterRequest("user@example.com", "가".repeat(25), "User", true)))
                .isInstanceOf(ResponseStatusException.class);
        verify(repository, never()).saveAndFlush(any());
    }
}
