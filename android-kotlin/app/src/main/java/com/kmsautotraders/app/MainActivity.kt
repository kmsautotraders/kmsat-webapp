package com.kmsautotraders.app

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.runtime.*
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.rememberNavController
import com.kmsautotraders.app.data.ApiClient
import com.kmsautotraders.app.ui.screens.*
import com.kmsautotraders.app.ui.theme.KmsTheme

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent {
            var isDark by remember { mutableStateOf(false) }
            KmsTheme(darkTheme = isDark) {
                val navController = rememberNavController()
                NavHost(navController = navController, startDestination = "home") {
                    composable("home") {
                        HomeScreen(
                            isDark = isDark,
                            onToggleTheme = { isDark = !isDark },
                            onCustomerClick = { navController.navigate("customer") },
                            onMechanicLoginClick = { navController.navigate("login/MECHANIC") },
                            onOwnerLoginClick = { navController.navigate("login/OWNER") }
                        )
                    }
                    composable("customer") {
                        CustomerCatalogScreen(onBack = { navController.popBackStack() })
                    }
                    composable("login/{role}") { backStackEntry ->
                        val role = backStackEntry.arguments?.getString("role") ?: "MECHANIC"
                        LoginScreen(
                            expectedRole = role,
                            onBack = { navController.popBackStack() },
                            onAuthenticated = { session ->
                                if (session.role == "OWNER") {
                                    navController.navigate("owner") {
                                        popUpTo("home")
                                    }
                                } else {
                                    navController.navigate("mechanic") {
                                        popUpTo("home")
                                    }
                                }
                            }
                        )
                    }
                    composable("mechanic") {
                        val session = ApiClient.currentSession
                        MechanicCatalogScreen(
                            mechanicName = session?.fullName ?: "Mechanic",
                            onLogout = {
                                ApiClient.clearSession()
                                navController.navigate("home") {
                                    popUpTo("home") { inclusive = true }
                                }
                            }
                        )
                    }
                    composable("owner") {
                        val session = ApiClient.currentSession
                        OwnerDashboardScreen(
                            ownerName = session?.fullName ?: "Owner",
                            onLogout = {
                                ApiClient.clearSession()
                                navController.navigate("home") {
                                    popUpTo("home") { inclusive = true }
                                }
                            }
                        )
                    }
                }
            }
        }
    }
}
