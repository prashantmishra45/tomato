FROM eclipse-temurin:21-jdk-alpine AS build
WORKDIR /project
COPY .mvn .mvn
COPY pom.xml mvnw ./
COPY src/main src/main
RUN sh mvnw -B -ntp package

FROM eclipse-temurin:21-jre-alpine
WORKDIR /app
COPY --from=build /project/target/*.jar app.jar
USER 10001:10001
EXPOSE 8080
HEALTHCHECK --start-period=60s --interval=15s --timeout=5s CMD wget -qO- http://127.0.0.1:${PORT:-8080}/actuator/health || exit 1
ENTRYPOINT ["java","-jar","app.jar"]
