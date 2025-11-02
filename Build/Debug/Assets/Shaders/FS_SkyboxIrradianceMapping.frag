#version 460 core

out vec4 FragColor;
in vec3 localPos;

uniform samplerCube envCubeMap;

const float PI = 3.14159265359;

void main()
{
	vec3 normal = normalize(localPos);
	vec3 irradiance = vec3(0.0);

	vec3 up = vec3(0.0, 1.0, 0.0);
	vec3 right = normalize(cross(up, normal));
	up = normalize(cross(normal, right));

	// Increase or decrease the accuracy of the irradiance
	float sampleDelta = 0.025;
	float nrSamples = 0.0;

	// Traverse the hemisphere 
	for(float phi = 0.0; phi < 2.0 * PI; phi += sampleDelta)
	{
		// First loop is running arround the equator so between 0 and 2 PI

		for(float theta = 0.0; theta < 0.5 * PI; theta += sampleDelta)
		{
			// Second loop is running arround the equator and north pole of the hemisphere so between 0 and PI/2
			// Basic maths nerd

			vec3 tangentSample = vec3(sin(theta) * cos(phi), sin(theta) * sin(phi), cos(theta));
			vec3 sampleVec = tangentSample.x * right + tangentSample.y * up + tangentSample.z * normal;

			irradiance += texture(envCubeMap, sampleVec).rgb * cos(theta) * sin(theta);
			nrSamples++;
		}
	}

	irradiance = PI * irradiance * (1.0 / nrSamples);

	FragColor = vec4(irradiance, 1.0);
}